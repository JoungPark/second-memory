import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalApiClient, InternalApiResponseError, REQUEST_CONTEXT_HEADERS } from '@second-memory/nest-internal-api';
import {
  MEMORY_WRITE_REJECTED,
  type CreateInternalMemoryRequest,
  type CreateMemoryResponse,
  type RequestContext,
  type UpdateInternalMemoryRequest,
  type UpdateInternalMemoryResponse,
} from '@second-memory/shared-types';

export class MemoryWriteRejectedError extends Error {
  constructor() {
    super('Memory write rejected');
    this.name = 'MemoryWriteRejectedError';
  }
}

export class MemoryNotFoundError extends Error {
  constructor() {
    super('Memory not found');
    this.name = 'MemoryNotFoundError';
  }
}

const REJECTED_STATUSES = [400, 401, 403, 404, 413, 422];

function contextHeaders(context: RequestContext): Record<string, string> {
  return {
    [REQUEST_CONTEXT_HEADERS.tenantId]: context.tenantId,
    [REQUEST_CONTEXT_HEADERS.userId]: context.userId,
  };
}

@Injectable()
export class InternalMemoryClient {
  private readonly baseUrl: string;
  private readonly timeoutMs?: number;

  constructor(
    config: ConfigService,
    private readonly internalApi: InternalApiClient,
  ) {
    this.baseUrl = config.get<string>('memoryServiceUrl', 'http://localhost:3001').replace(/\/$/, '');
    this.timeoutMs = config.get<boolean>('lambdaWeb') ? 25_000 : undefined;
  }

  async createMemory(context: RequestContext, request: CreateInternalMemoryRequest): Promise<CreateMemoryResponse> {
    try {
      return await this.internalApi.post<CreateMemoryResponse>(
        `${this.baseUrl}/internal/v1/memories`,
        request,
        this.timeoutMs,
        contextHeaders(context),
      );
    } catch (error) {
      if (
        error instanceof InternalApiResponseError &&
        (error.code === MEMORY_WRITE_REJECTED || REJECTED_STATUSES.includes(error.status))
      ) {
        throw new MemoryWriteRejectedError();
      }
      throw new ServiceUnavailableException('Memory service unavailable');
    }
  }

  async updateMemory(
    context: RequestContext,
    memoryId: string,
    request: UpdateInternalMemoryRequest,
  ): Promise<UpdateInternalMemoryResponse> {
    try {
      return await this.internalApi.put<UpdateInternalMemoryResponse>(
        `${this.baseUrl}/internal/v1/memories/${encodeURIComponent(memoryId)}`,
        request,
        this.timeoutMs,
        contextHeaders(context),
      );
    } catch (error) {
      if (error instanceof InternalApiResponseError && error.status === 404) throw new MemoryNotFoundError();
      throw new ServiceUnavailableException('Memory service unavailable');
    }
  }

  async deleteMemory(context: RequestContext, memoryId: string): Promise<void> {
    try {
      await this.internalApi.delete(
        `${this.baseUrl}/internal/v1/memories/${encodeURIComponent(memoryId)}`,
        this.timeoutMs,
        contextHeaders(context),
      );
    } catch (error) {
      if (error instanceof InternalApiResponseError && error.status === 404) throw new MemoryNotFoundError();
      throw new ServiceUnavailableException('Memory service unavailable');
    }
  }
}
