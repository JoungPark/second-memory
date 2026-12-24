import type {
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

  private async request(path: string, init: RequestInit): Promise<Response> {
    return authenticatedRequest(this.baseUrl, this.getIdToken, path, init, 'Integrations API');
  }
}
