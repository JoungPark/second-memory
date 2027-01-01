import { Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreditsClientService } from '@second-memory/nest-credits';
import { MEMORY_WRITE_REJECTED } from '@second-memory/shared-types';
import type {
  CreateInternalMemoryRequest,
  CreateMcpMemoryRequest,
  CreateMcpMemoryResponse,
  CreateMemoryRequest,
  CreateMemoryResponse,
  FetchMemoriesByIdsRequest,
  FetchMemoriesByIdsResponse,
  ListMemoriesQuery,
  ListMemoriesResponse,
  RequestContext,
  SearchMcpMemoriesRequest,
  SearchMcpMemoriesResponse,
  SearchMemoriesRequest,
  SearchMemoriesResponse,
  SearchMemoryResult,
  SummaryBySessionResponse,
  UpdateInternalMemoryRequest,
  UpdateInternalMemoryResponse,
} from '@second-memory/shared-types';
import type { EmbeddingStorageMode } from '../config/configuration';
import { EmbeddingService, EmbeddingUnavailableError } from '../embedding/embedding.service';
import { OutboxRelayService } from '../queue/outbox-relay.service';
import { MemoriesRepository, MemoryWriteRejectedError } from './memories.repository';

@Injectable()
export class MemoriesService {
  private readonly logger = new Logger(MemoriesService.name);
  private readonly storageMode: EmbeddingStorageMode;
  private readonly embeddingModel: string;
  private readonly contextTopK: number;

  constructor(
    private readonly repository: MemoriesRepository,
    private readonly outboxRelay: OutboxRelayService,
    private readonly embeddingService: EmbeddingService,
    private readonly configService: ConfigService,
    @Optional() private readonly credits?: CreditsClientService,
  ) {
    this.storageMode = this.configService.get<EmbeddingStorageMode>('embedding.storageMode', 'inline');
    this.embeddingModel = this.configService.get<string>('embedding.model', 'text-embedding-3-small');
    this.contextTopK = this.configService.get<number>('search.contextTopK', 5);
  }

  async createMemory(context: RequestContext, request: CreateMemoryRequest): Promise<CreateMemoryResponse> {
    const existing = await this.findExisting(context, request.idempotencyKey);
    if (existing) return existing;
    if (!this.credits) throw new ServiceUnavailableException('Credits unavailable');

    const chargeId = await this.credits.charge(context, 'capture');
    let writing = false;
    try {
      const result = await this.create(context, request, () => {
        writing = true;
      });
      if (!result.created) {
        await this.credits.refund(context, chargeId);
        return result.memory;
      }
      if (!request.includeContext) return result.memory;

      const relatedMemories = await this.findRelatedMemories(
        context,
        request.content,
        result.memory.id,
        result.embedding,
      );
      return { ...result.memory, relatedMemories };
    } catch (error) {
      if (!writing || error instanceof MemoryWriteRejectedError) await this.credits.refund(context, chargeId);
      if (error instanceof MemoryWriteRejectedError) throw error.originalError;
      if (error instanceof EmbeddingUnavailableError) throw new ServiceUnavailableException(error.message);
      throw error;
    }
  }

  async createMcpMemory(context: RequestContext, request: CreateMcpMemoryRequest): Promise<CreateMcpMemoryResponse> {
    return this.createMemory(context, {
      entryType: 'note',
      content: request.content,
      idempotencyKey: request.idempotencyKey,
      includeContext: false,
    });
  }

  async createInternalMemory(
    context: RequestContext,
    request: CreateInternalMemoryRequest,
  ): Promise<CreateMemoryResponse> {
    const existing = await this.findExisting(context, request.idempotencyKey);
    if (existing) return existing;
    try {
      return (await this.create(context, request)).memory;
    } catch (error) {
      if (error instanceof MemoryWriteRejectedError || error instanceof EmbeddingUnavailableError) {
        throw new ServiceUnavailableException({
          statusCode: 503,
          error: 'Service Unavailable',
          message: error instanceof EmbeddingUnavailableError ? error.message : 'Memory write rejected',
          code: MEMORY_WRITE_REJECTED,
        });
      }
      throw error;
    }
  }

  async updateInternalMemory(
    context: RequestContext,
    memoryId: string,
    request: UpdateInternalMemoryRequest,
  ): Promise<UpdateInternalMemoryResponse> {
    let ownedId: string | undefined;
    try {
      ownedId = await this.repository.findOwnedId(context, memoryId);
    } catch {
      throw new ServiceUnavailableException('Memory update unavailable');
    }
    if (!ownedId) throw new NotFoundException('Memory not found');

    let embedding: { vector: number[]; model: string };
    try {
      embedding = {
        vector: await this.embeddingService.embedText(request.content),
        model: this.embeddingModel,
      };
    } catch (error) {
      if (error instanceof EmbeddingUnavailableError) {
        throw new ServiceUnavailableException('Memory update unavailable');
      }
      throw error;
    }

    let updated: UpdateInternalMemoryResponse | undefined;
    try {
      updated = await this.repository.update(context, memoryId, request, embedding);
    } catch {
      throw new ServiceUnavailableException('Memory update unavailable');
    }

    if (!updated) throw new NotFoundException('Memory not found');
    return updated;
  }

  async deleteInternalMemory(context: RequestContext, memoryId: string): Promise<void> {
    let deleted: boolean;
    try {
      deleted = await this.repository.delete(context, memoryId);
    } catch {
      throw new ServiceUnavailableException('Memory delete unavailable');
    }

    if (!deleted) throw new NotFoundException('Memory not found');
  }

  async getMemoriesByIds(
    context: RequestContext,
    request: FetchMemoriesByIdsRequest,
  ): Promise<FetchMemoriesByIdsResponse> {
    try {
      return { memories: await this.repository.findByIds(context, request.memoryIds) };
    } catch {
      throw new ServiceUnavailableException('Memory lookup unavailable');
    }
  }

  async summaryBySession(context: RequestContext, sessionId: string): Promise<SummaryBySessionResponse> {
    try {
      return { summary: await this.repository.findSummaryBySession(context, sessionId) };
    } catch {
      throw new ServiceUnavailableException('Summary lookup unavailable');
    }
  }

  async listMemories(context: RequestContext, query: ListMemoriesQuery): Promise<ListMemoriesResponse> {
    return this.repository.list(context, query);
  }

  async searchMemories(context: RequestContext, request: SearchMemoriesRequest): Promise<SearchMemoriesResponse> {
    const { response } = await this.executeSearch(context, request);
    return response;
  }

  async searchExternalMemories(
    context: RequestContext,
    request: SearchMemoriesRequest,
  ): Promise<SearchMemoriesResponse> {
    if (!request.query.trim()) {
      return { results: [] };
    }
    if (!this.credits) throw new ServiceUnavailableException('Credits unavailable');

    const searchRequest: SearchMemoriesRequest = {
      query: request.query.trim(),
      topK: request.topK ?? 20,
    };
    const chargeId = await this.credits.charge(context, 'capture');
    let result: { response: SearchMemoriesResponse; embeddingUnavailable: boolean };

    try {
      result = await this.executeSearch(context, searchRequest);
    } catch (error) {
      await this.credits.refund(context, chargeId);
      throw error;
    }

    if (result.embeddingUnavailable) {
      await this.credits.refund(context, chargeId);
    }

    return result.response;
  }

  async searchMcpMemories(
    context: RequestContext,
    request: SearchMcpMemoriesRequest,
  ): Promise<SearchMcpMemoriesResponse> {
    return this.searchExternalMemories(context, {
      query: request.query,
      topK: request.topK ?? 10,
    });
  }

  private async executeSearch(
    context: RequestContext,
    request: SearchMemoriesRequest,
  ): Promise<{ response: SearchMemoriesResponse; embeddingUnavailable: boolean }> {
    const normalizedQuery = request.query.trim();

    if (!normalizedQuery) {
      return { response: { results: [] }, embeddingUnavailable: false };
    }

    let queryVector: number[] | undefined;
    let embeddingUnavailable = false;

    try {
      queryVector = await this.embeddingService.embedText(normalizedQuery);
    } catch (error) {
      if (error instanceof EmbeddingUnavailableError) {
        embeddingUnavailable = true;
        this.logger.warn(
          JSON.stringify({
            event: 'memory_search_fallback',
            reason: 'embedding_unavailable',
            message: error.message,
            tenantId: context.tenantId,
            userId: context.userId,
          }),
        );
      } else {
        throw error;
      }
    }

    if (queryVector) {
      const vectorResults = await this.repository.searchByVector(context, request, queryVector);

      if (vectorResults.length > 0) {
        return { response: { results: vectorResults }, embeddingUnavailable: false };
      }

      this.logger.warn(
        JSON.stringify({
          event: 'memory_search_fallback',
          reason: 'no_vector_results',
          tenantId: context.tenantId,
          userId: context.userId,
        }),
      );
    }

    return { response: await this.repository.searchByKeyword(context, request), embeddingUnavailable };
  }

  private async findExisting(context: RequestContext, key?: string) {
    if (!key) return undefined;
    const existing = await this.repository.findByIdempotencyKey(context, key);
    if (existing && this.storageMode === 'worker') void this.outboxRelay.relayPendingEvents();
    return existing;
  }

  private async findRelatedMemories(
    context: RequestContext,
    content: string,
    entryId: string,
    embedding?: { vector: number[]; model: string },
  ): Promise<SearchMemoryResult[]> {
    if (!embedding) return [];

    try {
      return await this.repository.searchByVector(
        context,
        { query: content, topK: this.contextTopK },
        embedding.vector,
        { excludeEntryId: entryId },
      );
    } catch (error) {
      this.logger.warn(
        JSON.stringify({
          event: 'memory_context_search_failed',
          message: error instanceof Error ? error.message : String(error),
          tenantId: context.tenantId,
          userId: context.userId,
          entryId,
        }),
      );
      return [];
    }
  }

  private async create(
    context: RequestContext,
    request: CreateMemoryRequest | CreateInternalMemoryRequest,
    onWrite?: () => void,
  ) {
    const embedding =
      this.storageMode === 'inline'
        ? { vector: await this.embeddingService.embedText(request.content), model: this.embeddingModel }
        : undefined;
    onWrite?.();
    const result = await this.repository.create(context, request, embedding);
    if (!embedding) void this.outboxRelay.relayPendingEvents();
    return { ...result, embedding };
  }
}
