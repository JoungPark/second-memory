import { Inject, Injectable } from '@nestjs/common';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import { OAUTH_CLIENT_RESOLVER, type OAuthClientResolver } from '../shared/oauth-client';
import { AUTHORIZATION_REQUEST_TTL_SECONDS, MAX_STATE_LENGTH, parseScopeList } from '../shared/oauth.constants';
import { randomToken } from '../shared/oauth-crypto';
import { OAuthProblem } from '../shared/oauth-errors';
import { OAuthSettings } from '../shared/oauth-settings';

const PKCE_CHALLENGE = /^[A-Za-z0-9\-._~]{43,128}$/;
const PRINTABLE_ASCII = /^[\x20-\x7E]*$/;

@Injectable()
export class OAuthAuthorizationService {
  constructor(
    @Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository,
    private readonly settings: OAuthSettings,
    @Inject(OAUTH_CLIENT_RESOLVER) private readonly clients: OAuthClientResolver,
  ) {}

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
}

function requiredQueryString(query: Record<string, unknown>, name: string): string {
  const value = query[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new OAuthProblem('invalid_request', `Missing or invalid parameter: ${name}`);
  }
  return value;
}
