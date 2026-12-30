import { Inject, Injectable, Logger } from '@nestjs/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import { OAuthLibraryModel } from '../library/oauth-library.model';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import { OAUTH_CLIENT_RESOLVER, type OAuthClientResolver } from '../shared/oauth-client';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTHORIZATION_CODE_TTL_SECONDS,
  OAUTH_GRANTS,
  REFRESH_TOKEN_TTL_SECONDS,
  type OAuthGrantType,
} from '../shared/oauth.constants';
import { sha256Hex } from '../shared/oauth-crypto';
import { OAuthProblem } from '../shared/oauth-errors';
import { OAuthSettings } from '../shared/oauth-settings';

export interface OAuthHttpResult {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export interface OAuthTokenInput {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  query: unknown;
  body: unknown;
}

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
};

@Injectable()
export class OAuthTokenService {
  private readonly logger = new Logger(OAuthTokenService.name);
  private readonly server: OAuth2Server;

  constructor(
    model: OAuthLibraryModel,
    private readonly settings: OAuthSettings,
    @Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository,
    @Inject(OAUTH_CLIENT_RESOLVER) private readonly clients: OAuthClientResolver,
  ) {
    this.server = new OAuth2Server({
      model: model as unknown as OAuth2Server.AuthorizationCodeModel,
      requirePKCE: true,
      enablePlainPKCE: false,
      allowEmptyState: true,
      authorizationCodeLifetime: AUTHORIZATION_CODE_TTL_SECONDS,
      accessTokenLifetime: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenLifetime: REFRESH_TOKEN_TTL_SECONDS,
      alwaysIssueNewRefreshToken: true,
      allowExtendedTokenAttributes: false,
      requireClientAuthentication: { authorization_code: false, refresh_token: false },
    } as OAuth2Server.ServerOptions);
  }

  async issueToken(input: OAuthTokenInput): Promise<OAuthHttpResult> {
    const body = asRecord(input.body);
    const grantType = body.grant_type;
    if (grantType !== undefined && !OAUTH_GRANTS.includes(grantType as OAuthGrantType)) {
      return this.errorResult(400, 'unsupported_grant_type', 'Unsupported grant type');
    }
    if (OAUTH_GRANTS.includes(grantType as OAuthGrantType) && body.resource !== this.settings.mcpResourceUrl) {
      return this.errorResult(400, 'invalid_target', 'Resource must match the configured MCP resource');
    }

    const request = new OAuth2Server.Request({
      headers: normalizeHeaders(input.headers),
      method: input.method,
      query: asRecord(input.query),
      body,
    });
    const response = new OAuth2Server.Response();
    try {
      await this.server.token(request, response);
      return {
        status: 200,
        headers: { ...response.headers, ...NO_STORE_HEADERS },
        body: asRecord(response.body),
      };
    } catch (error) {
      const status = response.status ?? 500;
      if (status >= 500) {
        this.logger.error(`OAuth token request failed: ${error instanceof Error ? error.name : 'unknown'}`);
        return this.errorResult(500, 'server_error', 'Server error');
      }
      const responseBody = asRecord(response.body);
      const errorCode = typeof responseBody.error === 'string' ? responseBody.error : 'invalid_request';
      const description =
        typeof responseBody.error_description === 'string' ? responseBody.error_description : 'Invalid request';
      return {
        status,
        headers: { ...response.headers, ...NO_STORE_HEADERS },
        body: { error: errorCode, error_description: description },
      };
    }
  }

  async revokeToken(body: unknown): Promise<void> {
    const record = asRecord(body);
    const clientId = record.client_id;
    if (typeof clientId !== 'string' || clientId.length === 0) {
      throw new OAuthProblem('invalid_request', 'Missing parameter: client_id');
    }
    const token = record.token;
    if (typeof token !== 'string' || token.length === 0) {
      throw new OAuthProblem('invalid_request', 'Missing parameter: token');
    }
    const client = await this.clients.resolveClient(clientId);
    if (!client) throw new OAuthProblem('invalid_client', 'Unknown client');

    const tokenHash = sha256Hex(token);
    const accessToken = await this.repository.getAccessToken(tokenHash);
    if (accessToken) {
      if (accessToken.clientId === clientId) await this.repository.deleteAccessToken(tokenHash);
      return;
    }
    const refreshToken = await this.repository.getRefreshToken(tokenHash);
    if (refreshToken && refreshToken.clientId === clientId) {
      await this.repository.revokeGrant(refreshToken.userId, refreshToken.grantId, new Date().toISOString());
    }
  }

  private errorResult(status: number, error: string, description: string): OAuthHttpResult {
    return {
      status,
      headers: { ...NO_STORE_HEADERS },
      body: { error, error_description: description },
    };
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalizeHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string | string[]> {
  const normalized: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) normalized[name] = value;
  }
  return normalized;
}
