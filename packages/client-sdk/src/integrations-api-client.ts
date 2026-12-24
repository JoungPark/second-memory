import type {
  GmailSyncResponse,
  ListConnectionsResponse,
  StartConnectionRequest,
  StartConnectionResponse,
} from '@second-memory/shared-types';

import { authenticatedRequest } from './request.js';
import type { GetIdToken } from './types.js';

export interface IntegrationsApiClientOptions {
  baseUrl: string;
  getIdToken: GetIdToken;
}

export type GmailSyncConflictCode = 'NEEDS_REAUTH' | 'SYNC_IN_PROGRESS';

export class GmailSyncConflictError extends Error {
  constructor(
    readonly code: GmailSyncConflictCode,
    message = code === 'NEEDS_REAUTH' ? 'Gmail connection needs to be reconnected' : 'A sync is already in progress',
  ) {
    super(message);
    this.name = 'GmailSyncConflictError';
  }
}

function mapGmailSyncError(status: number, _statusText: string, body: string): Error | undefined {
  if (status !== 409) return undefined;
  try {
    const parsed = JSON.parse(body) as { code?: unknown; message?: unknown };
    if (parsed.code === 'NEEDS_REAUTH' || parsed.code === 'SYNC_IN_PROGRESS') {
      return new GmailSyncConflictError(parsed.code, typeof parsed.message === 'string' ? parsed.message : undefined);
    }
  } catch {
    // Fall through to the standard integrations API error.
  }
  return undefined;
}

export class IntegrationsApiClient {
  private readonly baseUrl: string;
  private readonly getIdToken: GetIdToken;

  constructor(options: IntegrationsApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getIdToken = options.getIdToken;
  }

  async listConnections(): Promise<ListConnectionsResponse> {
    const response = await this.request('/v1/connections', { method: 'GET' });
    return response.json() as Promise<ListConnectionsResponse>;
  }

  async startConnection(body: StartConnectionRequest = {}): Promise<StartConnectionResponse> {
    const response = await this.request('/v1/connections/google/start', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return response.json() as Promise<StartConnectionResponse>;
  }

  async deleteConnection(connectionId: string): Promise<void> {
    await this.request(`/v1/connections/${encodeURIComponent(connectionId)}`, { method: 'DELETE' });
  }

  async syncGmailConnection(connectionId: string): Promise<GmailSyncResponse> {
    const response = await authenticatedRequest(
      this.baseUrl,
      this.getIdToken,
      '/v1/integrations/gmail/sync',
      { method: 'POST', body: JSON.stringify({ connectionId }) },
      'Integrations API',
      { mapError: mapGmailSyncError },
    );
    return response.json() as Promise<GmailSyncResponse>;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    return authenticatedRequest(this.baseUrl, this.getIdToken, path, init, 'Integrations API');
  }
}
