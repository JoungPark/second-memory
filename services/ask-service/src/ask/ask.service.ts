import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreditsClientService } from '@second-memory/nest-credits';
import type {
  AskCitation,
  AskCloseRequest,
  AskEndRequest,
  AskEndResponse,
  AskMessageRequest,
  AskMessageResponse,
  RequestContext,
  SearchMemoryResult,
} from '@second-memory/shared-types';
import { OpenAiCompatibleService } from '../llm/openai-compatible.service';
import type { ChatMessage } from '../llm/llm.types';
import { MemoryClientService, SummaryWriteRejectedError } from '../memory/memory-client.service';
import { SessionStore, type SessionTransaction, type SessionTurn } from '../sessions/session-store';
import { buildSummaryPrompt, buildSystemPrompt, truncateExcerpt } from './prompts';

const DEFAULT_TOP_K = 5;

@Injectable()
export class AskService {
  private readonly logger = new Logger(AskService.name);
  private readonly confidenceThreshold: number;

  constructor(
    private readonly configService: ConfigService,
    private readonly memoryClient: MemoryClientService,
    private readonly sessionStore: SessionStore,
    private readonly llmService: OpenAiCompatibleService,
    private readonly credits: CreditsClientService,
  ) {
    this.confidenceThreshold = this.configService.get<number>('confidenceThreshold', 0.35);
  }

  async sendMessage(context: RequestContext, request: AskMessageRequest): Promise<AskMessageResponse> {
    let chargeId = request.sessionId ? undefined : await this.credits.charge(context, 'ask_message');
    let saving = false;
    try {
      return await this.sessionStore.withSession(context, request.sessionId, async (session) => {
        if (session.state.pendingSummary) throw new ConflictException('A summary save is pending');
        chargeId ??= await this.credits.charge(context, 'ask_message');
        return this.reply(context, request, session, () => {
          saving = true;
        });
      });
    } catch (error) {
      if (chargeId && (!saving || error instanceof ConflictException || error instanceof PayloadTooLargeException)) {
        await this.credits.refund(context, chargeId);
      }
      throw error;
    }
  }

  private async reply(
    context: RequestContext,
    request: AskMessageRequest,
    { state, save }: SessionTransaction,
    onSave: () => void,
  ): Promise<AskMessageResponse> {
    const topK = Math.min(Math.max(request.topK ?? DEFAULT_TOP_K, 1), 50);
    const injectedMemories = await this.resolveInjectedMemories(context, request.memoryIds);
    const usingInjectedContext = injectedMemories !== null;
    const memories =
      injectedMemories ??
      (
        await this.memoryClient.searchMemories(context, {
          query: this.buildSearchQuery(state.turns, request.message),
          topK,
          filters: request.filters,
        })
      ).results;

    const confidence = usingInjectedContext ? 1 : this.computeConfidence(memories);
    const lowConfidenceFlag = usingInjectedContext ? false : confidence < this.confidenceThreshold;
    const citations = this.buildCitations(memories);
    const messages = this.buildChatMessages(
      state.turns,
      request.message,
      memories,
      lowConfidenceFlag,
      usingInjectedContext,
    );

    const completion = await this.llmService.chat(messages);

    state.turns.push(
      {
        role: 'user',
        content: request.message,
      },
      {
        role: 'assistant',
        content: completion.content,
        citedMemoryIds: citations.map((citation) => citation.memoryId),
      },
    );
    onSave();
    await save();

    return {
      sessionId: state.sessionId,
      answer: completion.content,
      citations,
      confidence,
      lowConfidenceFlag,
    };
  }

  async endSession(context: RequestContext, request: AskEndRequest): Promise<AskEndResponse> {
    try {
      return await this.sessionStore.withSession(context, request.sessionId, (session) =>
        this.saveSummary(context, session),
      );
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      const saved = await this.memoryClient.summaryBySession(context, request.sessionId);
      if (saved) return saved;
      throw error;
    }
  }

  private async saveSummary(
    context: RequestContext,
    { state, save, remove }: SessionTransaction,
  ): Promise<AskEndResponse> {
    if (state.turns.length === 0) throw new BadRequestException('Cannot save an empty conversation');
    if (state.pendingSummary) {
      const saved = await this.memoryClient.summaryBySession(context, state.sessionId);
      if (saved) {
        await this.removeSavedSession(remove);
        return saved;
      }
    }

    const previousChargeId = state.pendingSummary?.chargeId;
    const chargeId = await this.credits.charge(context, 'ask_summary', previousChargeId);
    let writingSummary = false;
    try {
      if (!state.pendingSummary) {
        const completion = await this.llmService.chat([{ role: 'system', content: buildSummaryPrompt(state.turns) }]);
        state.pendingSummary = {
          text: completion.content.trim(),
          references: this.collectSourceReferences(state.turns),
        };
      }
      if (state.pendingSummary.chargeId !== chargeId) {
        state.pendingSummary.chargeId = chargeId;
        await save();
      }
      const { text: summaryText, references } = state.pendingSummary;

      writingSummary = true;
      const created = await this.memoryClient.createInternalMemory(context, {
        entryType: 'conversation_summary',
        content: summaryText,
        sourceReferences: references,
        idempotencyKey: state.sessionId,
      });

      await this.removeSavedSession(remove);

      return {
        summaryId: created.id,
        summaryText,
        references,
      };
    } catch (error) {
      if (chargeId !== previousChargeId && (!writingSummary || error instanceof SummaryWriteRejectedError)) {
        await this.credits.refund(context, chargeId);
      } else {
        const saved = await this.memoryClient.summaryBySession(context, state.sessionId).catch(() => null);
        if (saved) {
          await this.removeSavedSession(remove);
          return saved;
        }
      }
      throw error;
    }
  }

  private async removeSavedSession(remove: SessionTransaction['remove']): Promise<void> {
    try {
      await remove();
    } catch {
      this.logger.warn('Failed to close session after saving its summary');
    }
  }

  async closeSession(context: RequestContext, request: AskCloseRequest): Promise<void> {
    await this.sessionStore.deleteSession(context, request.sessionId);
  }

  private collectSourceReferences(turns: Array<{ citedMemoryIds?: string[] }>): string[] {
    const references = new Set<string>();

    for (const turn of turns) {
      for (const memoryId of turn.citedMemoryIds ?? []) {
        references.add(memoryId);
      }
    }

    return [...references];
  }

  private async resolveInjectedMemories(
    context: RequestContext,
    memoryIds: string[] | undefined,
  ): Promise<SearchMemoryResult[] | null> {
    const uniqueIds = [...new Set(memoryIds ?? [])];
    if (uniqueIds.length === 0) {
      return null;
    }

    const { memories } = await this.memoryClient.getMemoriesByIds(context, uniqueIds);
    if (memories.length === 0) {
      return null;
    }

    return memories.map((memory) => ({ ...memory, score: 1 }));
  }

  private buildSearchQuery(turns: SessionTurn[], message: string): string {
    const earlierQuestions = turns
      .filter((turn) => turn.role === 'user')
      .slice(-4)
      .map((turn) => turn.content)
      .join('\n')
      .slice(-1500);

    return earlierQuestions ? `${earlierQuestions}\n${message}` : message;
  }

  private computeConfidence(results: SearchMemoryResult[]): number {
    if (results.length === 0) {
      return 0;
    }

    const maxScore = Math.max(...results.map((result) => result.score));
    return Math.min(Math.max(maxScore, 0), 1);
  }

  private buildCitations(results: SearchMemoryResult[]): AskCitation[] {
    return results.map((result) => ({
      memoryId: result.id,
      entryType: result.entryType,
      excerpt: truncateExcerpt(result.content),
    }));
  }

  private buildChatMessages(
    priorTurns: Array<{ role: 'user' | 'assistant'; content: string }>,
    userMessage: string,
    memories: SearchMemoryResult[],
    lowConfidence: boolean,
    injectedContext: boolean,
  ): ChatMessage[] {
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt({ memories, lowConfidence, injectedContext }),
      },
    ];

    for (const turn of priorTurns) {
      messages.push({
        role: turn.role,
        content: turn.content,
      });
    }

    messages.push({
      role: 'user',
      content: userMessage,
    });

    return messages;
  }
}
