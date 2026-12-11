import { Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreditsClientService } from '@second-memory/nest-credits';
import { MEMORY_WRITE_REJECTED } from '@second-memory/shared-types';
import type {
  CreateInternalMemoryRequest,
  CreateMemoryRequest,
  CreateMemoryResponse,
  ListMemoriesQuery,
  ListMemoriesResponse,
  RequestContext,
  SearchMemoriesRequest,
  SearchMemoriesResponse,
  SummaryBySessionResponse,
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

  constructor(
    private readonly repository: MemoriesRepository,
    private readonly outboxRelay: OutboxRelayService,
    private readonly embeddingService: EmbeddingService,
    private readonly configService: ConfigService,
    @Optional() private readonly credits?: CreditsClientService,
  ) {
    this.storageMode = this.configService.get<EmbeddingStorageMode>('embedding.storageMode', 'inline');
    this.embeddingModel = this.configService.get<string>('embedding.model', 'text-embedding-3-small');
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
      if (!result.created) await this.credits.refund(context, chargeId);
      return result.memory;
    } catch (error) {
      if (!writing || error instanceof MemoryWriteRejectedError) await this.credits.refund(context, chargeId);
      if (error instanceof MemoryWriteRejectedError) throw error.originalError;
      if (error instanceof EmbeddingUnavailableError) throw new ServiceUnavailableException(error.message);
      throw error;
    }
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
    const normalizedQuery = request.query.trim();

    if (!normalizedQuery) {
      return { results: [] };
    }

    let queryVector: number[] | undefined;

    try {
      queryVector = await this.embeddingService.embedText(normalizedQuery);
    } catch (error) {
      if (error instanceof EmbeddingUnavailableError) {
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
        return { results: vectorResults };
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

    return this.repository.searchByKeyword(context, request);
  }

  private async findExisting(context: RequestContext, key?: string) {
    if (!key) return undefined;
    const existing = await this.repository.findByIdempotencyKey(context, key);
    if (existing && this.storageMode === 'worker') void this.outboxRelay.relayPendingEvents();
    return existing;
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
    return result;
  }
}
