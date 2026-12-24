import { randomUUID } from 'node:crypto';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { RequestContext } from '@second-memory/shared-types';
import { IntegrationCreditsClient } from '../credits/integration-credits.client';
import { InternalMemoryClient, MemoryWriteRejectedError } from '../memory/internal-memory.client';

export type MemoryCaptureStatus = 'pending' | 'summarized' | 'done' | 'failed';

export interface MemoryCaptureSource {
  context: RequestContext;
  provider: string;
  externalId: string;
  sourceUrl: string;
  occurredAt?: string;
  idempotencyKey: string;
  entryType: 'email';
}

export interface MemoryCaptureState {
  status: MemoryCaptureStatus;
  chargeId: string;
  generatedContent?: string;
  memoryId?: string;
  lastError?: string;
}

export interface MemoryCaptureResult {
  memoryId: string;
}

@Injectable()
export class MemoryCaptureService {
  constructor(
    private readonly credits: IntegrationCreditsClient,
    private readonly memory: InternalMemoryClient,
  ) {}

  async capture(
    source: MemoryCaptureSource,
    initialState: MemoryCaptureState,
    persist: (state: MemoryCaptureState) => Promise<void>,
    summarize: () => Promise<string>,
  ): Promise<MemoryCaptureResult> {
    let state: MemoryCaptureState = { ...initialState };
    if (state.status === 'done' && state.memoryId) {
      return { memoryId: state.memoryId };
    }

    if (state.status !== 'summarized' || !state.generatedContent) {
      state = { status: 'pending', chargeId: state.chargeId };
      await persist(state);

      let chargeOutcome = await this.credits.charge(source.context, state.chargeId);
      if (chargeOutcome === 'already_refunded') {
        state = { ...state, chargeId: randomUUID() };
        await persist(state);
        chargeOutcome = await this.credits.charge(source.context, state.chargeId);
        if (chargeOutcome !== 'charged') {
          throw new ServiceUnavailableException('Credits unavailable');
        }
      }

      let content: string;
      try {
        content = (await summarize()).trim();
        if (!content) {
          throw new ServiceUnavailableException('LLM returned an empty response');
        }
      } catch (error) {
        await this.credits.refund(source.context, state.chargeId);
        await persist({ status: 'failed', chargeId: state.chargeId, lastError: 'llm_failed' });
        throw error instanceof ServiceUnavailableException
          ? error
          : new ServiceUnavailableException('LLM request failed');
      }

      state = {
        status: 'summarized',
        chargeId: state.chargeId,
        generatedContent: content,
      };
      await persist(state);
    }

    const content = state.generatedContent;
    if (!content) throw new ServiceUnavailableException('LLM returned an empty response');
    try {
      const created = await this.memory.createMemory(source.context, {
        entryType: source.entryType,
        content,
        ...(source.occurredAt === undefined ? {} : { occurredAt: source.occurredAt }),
        sourceReferences: [source.sourceUrl],
        idempotencyKey: source.idempotencyKey,
      });
      const next: MemoryCaptureState = {
        status: 'done',
        chargeId: state.chargeId,
        generatedContent: content,
        memoryId: created.id,
      };
      await persist(next);
      return { memoryId: created.id };
    } catch (error) {
      if (error instanceof MemoryWriteRejectedError) {
        await this.credits.refund(source.context, state.chargeId);
        await persist({ status: 'failed', chargeId: state.chargeId, lastError: 'memory_rejected' });
        throw new ServiceUnavailableException('Memory service unavailable');
      }
      throw error;
    }
  }
}
