import { Injectable } from '@nestjs/common';
import type {
  CreateMcpMemoryRequest,
  CreateMcpMemoryResponse,
  RequestContext,
  SearchMcpMemoriesRequest,
  SearchMcpMemoriesResponse,
} from '@second-memory/shared-types';
import { InternalApiClient, REQUEST_CONTEXT_HEADERS } from '@second-memory/nest-internal-api';
import { McpSettings } from '../settings/mcp-settings';

const MEMORY_TIMEOUT_MS = 20_000;

@Injectable()
export class McpMemoryClient {
  private readonly baseUrl: string;

  constructor(
    private readonly internalApi: InternalApiClient,
    settings: McpSettings,
  ) {
    this.baseUrl = `${settings.memoryServiceUrl}/internal/v1/mcp/memories`;
  }

  searchMemories(context: RequestContext, request: SearchMcpMemoriesRequest): Promise<SearchMcpMemoriesResponse> {
    return this.internalApi.post<SearchMcpMemoriesResponse>(
      `${this.baseUrl}/search`,
      request,
      MEMORY_TIMEOUT_MS,
      contextHeaders(context),
    );
  }

  createMemory(context: RequestContext, request: CreateMcpMemoryRequest): Promise<CreateMcpMemoryResponse> {
    return this.internalApi.post<CreateMcpMemoryResponse>(
      this.baseUrl,
      request,
      MEMORY_TIMEOUT_MS,
      contextHeaders(context),
    );
  }
}

function contextHeaders(context: RequestContext): Record<string, string> {
  return {
    [REQUEST_CONTEXT_HEADERS.tenantId]: context.tenantId,
    [REQUEST_CONTEXT_HEADERS.userId]: context.userId,
  };
}
