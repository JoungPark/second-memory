import type {
  OAuthConsentDecisionRequest,
  OAuthConsentDecisionResponse,
  OAuthConsentDetails,
  OAuthGrantListResponse,
} from '@second-memory/shared-types';

import { authenticatedRequest } from './request.js';
import type { GetIdToken } from './types.js';

export interface OAuthApiClientOptions {
  baseUrl: string;
  getIdToken: GetIdToken;
}

export class OAuthConsentRequestUnavailableError extends Error {
  constructor(message = 'This authorization request is invalid or expired.') {
    super(message);
    this.name = 'OAuthConsentRequestUnavailableError';
  }
}

function mapConsentDetailsError(status: number): Error | undefined {
  return status === 404 ? new OAuthConsentRequestUnavailableError() : undefined;
}

function mapConsentDecisionError(status: number): Error | undefined {
  return status === 400 || status === 404 ? new OAuthConsentRequestUnavailableError() : undefined;
}

export class OAuthApiClient {
  private readonly baseUrl: string;
  private readonly getIdToken: GetIdToken;

  constructor(options: OAuthApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getIdToken = options.getIdToken;
  }

  async getConsentDetails(requestId: string, signal?: AbortSignal): Promise<OAuthConsentDetails> {
    const response = await authenticatedRequest(
      this.baseUrl,
      this.getIdToken,
      `/v1/oauth/authorizations/${encodeURIComponent(requestId)}`,
      { method: 'GET', signal },
      'OAuth API',
      { mapError: mapConsentDetailsError },
    );
    return response.json() as Promise<OAuthConsentDetails>;
  }

  async decideConsent(requestId: string, body: OAuthConsentDecisionRequest): Promise<OAuthConsentDecisionResponse> {
    const response = await authenticatedRequest(
      this.baseUrl,
      this.getIdToken,
      `/v1/oauth/authorizations/${encodeURIComponent(requestId)}/decision`,
      { method: 'POST', body: JSON.stringify(body) },
      'OAuth API',
      { mapError: mapConsentDecisionError },
    );
    return response.json() as Promise<OAuthConsentDecisionResponse>;
  }

  async listGrants(): Promise<OAuthGrantListResponse> {
    const response = await authenticatedRequest(
      this.baseUrl,
      this.getIdToken,
      '/v1/oauth/grants',
      { method: 'GET' },
      'OAuth API',
    );
    return response.json() as Promise<OAuthGrantListResponse>;
  }

  async revokeGrant(grantId: string): Promise<void> {
    await authenticatedRequest(
      this.baseUrl,
      this.getIdToken,
      `/v1/oauth/grants/${encodeURIComponent(grantId)}`,
      { method: 'DELETE' },
      'OAuth API',
    );
  }
}
