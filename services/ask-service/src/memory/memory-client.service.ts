import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AskEndResponse,
  CreateInternalMemoryRequest,
  CreateMemoryResponse,
  FetchMemoriesByIdsResponse,
  RequestContext,
  SearchMemoriesRequest,
  SearchMemoriesResponse,
  SummaryBySessionResponse,
} from '@second-memory/shared-types';
import { MEMORY_WRITE_REJECTED } from '@second-memory/shared-types';
import { InternalApiClient, InternalApiResponseError, REQUEST_CONTEXT_HEADERS } from '@second-memory/nest-internal-api';

export class SummaryWriteRejectedError extends ServiceUnavailableException {
  constructor() {
    super('Memory service unavailable');
  }
}

@Injectable()
export class MemoryClientService {
  private readonly baseUrl: string;
  private readonly timeoutMs?: number;

  constructor(
    config: ConfigService,
    private readonly internalApi: InternalApiClient,
  ) {
    this.baseUrl = config.get<string>('memoryServiceUrl', 'http://localhost:3001').replace(/\/$/, '');
    this.timeoutMs = config.get<boolean>('lambdaWeb') ? 25_000 : undefined;
  }

  searchMemories(context: RequestContext, request: SearchMemoriesRequest): Promise<SearchMemoriesResponse> {
    return this.post('/internal/v1/memories/search', request, context);
  }

  createInternalMemory(context: RequestContext, request: CreateInternalMemoryRequest): Promise<CreateMemoryResponse> {
    return this.post('/internal/v1/memories', request, context);
  }

  getMemoriesByIds(context: RequestContext, memoryIds: string[]): Promise<FetchMemoriesByIdsResponse> {
    return this.post('/internal/v1/memories/by-ids', { memoryIds }, context);
  }

  async summaryBySession(context: RequestContext, sessionId: string): Promise<AskEndResponse | null> {
    const { summary } = await this.post<SummaryBySessionResponse>(
      '/internal/v1/memories/summary-by-session',
      { sessionId },
      context,
    );
    return summary;
  }

  private async post<T>(path: string, request: object, context: RequestContext): Promise<T> {
    try {
      return await this.internalApi.post(this.baseUrl + path, request, this.timeoutMs, {
        [REQUEST_CONTEXT_HEADERS.tenantId]: context.tenantId,
        [REQUEST_CONTEXT_HEADERS.userId]: context.userId,
      });
    } catch (error) {
      if (
        path === '/internal/v1/memories' &&
        error instanceof InternalApiResponseError &&
        (error.code === MEMORY_WRITE_REJECTED || [400, 401, 403, 404, 413, 422].includes(error.status))
      ) {
        throw new SummaryWriteRejectedError();
      }
      throw new ServiceUnavailableException('Memory service unavailable');
    }
  }
}
