import { Inject, Injectable } from '@nestjs/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import { OAuthLibraryModel } from '../library/oauth-library.model';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import { OAUTH_CLIENT_RESOLVER, type OAuthClientResolver } from '../shared/oauth-client';
import {
  AUTHORIZATION_CODE_TTL_SECONDS,
  AUTHORIZATION_REQUEST_TTL_SECONDS,
  canonicalScopes,
  MAX_STATE_LENGTH,
  parseScopeList,
} from '../shared/oauth.constants';
import { randomToken } from '../shared/oauth-crypto';
import { OAuthProblem } from '../shared/oauth-errors';
import { OAuthSettings } from '../shared/oauth-settings';

const PKCE_CHALLENGE = /^[A-Za-z0-9\-._~]{43,128}$/;
const PRINTABLE_ASCII = /^[\x20-\x7E]*$/;

export interface OAuthAccount {
  userId: string;
  tenantId: string;
}

@Injectable()
export class OAuthAuthorizationService {
  private readonly server: OAuth2Server;

  constructor(
    @Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository,
    private readonly settings: OAuthSettings,
    @Inject(OAUTH_CLIENT_RESOLVER) private readonly clients: OAuthClientResolver,
    model: OAuthLibraryModel,
  ) {
    this.server = new OAuth2Server({
      model: model as unknown as OAuth2Server.AuthorizationCodeModel,
    });
  }

  async createAuthorizationRequest(query: Record<string, unknown>): Promise<{ redirectUrl: string }> {
    const clientId = requiredQueryString(query, 'client_id');
    const client = await this.clients.resolveClient(clientId);
    if (!client) throw new OAuthProblem('invalid_client', 'Unknown client');
    if (client.tokenEndpointAuthMethod !== 'none') {
      throw new OAuthProblem('invalid_client', 'Only public clients are supported');
    }
    if (!client.grantTypes.includes('authorization_code')) {
      throw new OAuthProblem('unauthorized_client', 'Client cannot use authorization_code');
    }

    const redirectUri = requiredQueryString(query, 'redirect_uri');
    if (!client.redirectUris.includes(redirectUri)) {
      throw new OAuthProblem('invalid_request', 'redirect_uri does not match registered client metadata');
    }

    const responseType = requiredQueryString(query, 'response_type');
    if (responseType !== 'code') {
      throw new OAuthProblem('unsupported_response_type', 'Only response_type=code is supported');
    }

    const codeChallenge = requiredQueryString(query, 'code_challenge');
    if (!PKCE_CHALLENGE.test(codeChallenge)) {
      throw new OAuthProblem('invalid_request', 'code_challenge is missing or invalid');
    }
    const codeChallengeMethod = requiredQueryString(query, 'code_challenge_method');
    if (codeChallengeMethod !== 'S256') {
      throw new OAuthProblem('invalid_request', 'code_challenge_method must be S256');
    }

    const resource = requiredQueryString(query, 'resource');
    if (resource !== this.settings.mcpResourceUrl) {
      throw new OAuthProblem('invalid_target', 'Resource is not supported');
    }

    const scopeValue = query.scope;
    if (typeof scopeValue !== 'string') {
      throw new OAuthProblem('invalid_scope', 'A supported scope is required');
    }
    const scopes = parseScopeList(scopeValue);
    if (!scopes) throw new OAuthProblem('invalid_scope', 'Requested scope is not supported');

    let state: string | undefined;
    if (query.state !== undefined) {
      if (
        typeof query.state !== 'string' ||
        query.state.length > MAX_STATE_LENGTH ||
        !PRINTABLE_ASCII.test(query.state)
      ) {
        throw new OAuthProblem('invalid_request', 'Invalid state parameter');
      }
      if (query.state.length > 0) state = query.state;
    }

    const requestId = randomToken(32);
    const expiresAt = new Date(Date.now() + AUTHORIZATION_REQUEST_TTL_SECONDS * 1000).toISOString();
    await this.repository.putPendingRequest({
      requestId,
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUri,
      codeChallenge,
      codeChallengeMethod: 'S256',
      resource,
      scopes,
      state,
      expiresAt,
    });

    const consentUrl = new URL(this.settings.consentUrl);
    consentUrl.searchParams.set('request_id', requestId);
    return { redirectUrl: consentUrl.toString() };
  }

  async approvePendingRequest(requestId: string, account: OAuthAccount): Promise<{ redirectUrl: string }> {
    const pending = await this.repository.consumePendingRequest(requestId);
    if (!pending || Date.parse(pending.expiresAt) <= Date.now()) {
      throw new OAuthProblem('invalid_request', 'Authorization request is invalid or expired');
    }
    if (pending.resource !== this.settings.mcpResourceUrl || !canonicalScopes(pending.scopes)) {
      throw new OAuthProblem('invalid_request', 'Authorization request is invalid');
    }

    const request = new OAuth2Server.Request({
      headers: {},
      method: 'GET',
      query: {
        client_id: pending.clientId,
        redirect_uri: pending.redirectUri,
        response_type: 'code',
        code_challenge: pending.codeChallenge,
        code_challenge_method: 'S256',
        scope: pending.scopes.join(' '),
        resource: pending.resource,
        ...(pending.state === undefined ? {} : { state: pending.state }),
      },
      body: {},
    });
    const response = new OAuth2Server.Response();
    try {
      await this.server.authorize(request, response, {
        authenticateHandler: {
          handle: () => ({
            userId: account.userId,
            tenantId: account.tenantId,
            resource: pending.resource,
          }),
        },
        authorizationCodeLifetime: AUTHORIZATION_CODE_TTL_SECONDS,
        requirePKCE: true,
        allowEmptyState: true,
      } as OAuth2Server.AuthorizeOptions);
    } catch (error) {
      if (error instanceof OAuth2Server.OAuthError) {
        const status = error.code >= 400 && error.code < 500 ? error.code : 500;
        throw new OAuthProblem(error.name, error.message, status);
      }
      throw new OAuthProblem('server_error', 'Authorization failed', 500);
    }

    const location = response.get('Location');
    if (!location) throw new OAuthProblem('server_error', 'Authorization failed', 500);
    const redirectUrl = new URL(location);
    redirectUrl.searchParams.set('iss', this.settings.issuerUrl);
    return { redirectUrl: redirectUrl.toString() };
  }
}

function requiredQueryString(query: Record<string, unknown>, name: string): string {
  const value = query[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new OAuthProblem('invalid_request', `Missing or invalid parameter: ${name}`);
  }
  return value;
}
