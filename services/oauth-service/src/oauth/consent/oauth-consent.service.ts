import { Inject, Injectable } from '@nestjs/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import type { OAuthConsentDetails } from '@second-memory/shared-types';
import { OAuthLibraryModel } from '../library/oauth-library.model';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import { AUTHORIZATION_CODE_TTL_SECONDS, canonicalScopes } from '../shared/oauth.constants';
import { OAuthProblem } from '../shared/oauth-errors';
import { OAuthSettings } from '../shared/oauth-settings';

export interface OAuthAccount {
  userId: string;
  tenantId: string;
}

@Injectable()
export class OAuthConsentService {
  private readonly server: OAuth2Server;

  constructor(
    @Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository,
    private readonly settings: OAuthSettings,
    model: OAuthLibraryModel,
  ) {
    this.server = new OAuth2Server({
      model: model as unknown as OAuth2Server.AuthorizationCodeModel,
    });
  }

  async getConsentDetails(requestId: string): Promise<OAuthConsentDetails> {
    const pending = await this.repository.getPendingRequest(requestId);
    if (!pending || !this.isValidPendingRequest(pending)) {
      throw new OAuthProblem('invalid_request', 'Authorization request is invalid or expired', 404);
    }
    return {
      clientName: pending.clientName,
      scopes: pending.scopes,
      resource: pending.resource,
      redirectUri: pending.redirectUri,
      redirectHost: new URL(pending.redirectUri).host,
      expiresAt: pending.expiresAt,
    };
  }

  async approvePendingRequest(requestId: string, account: OAuthAccount): Promise<{ redirectUrl: string }> {
    const pending = await this.consumeValidPendingRequest(requestId);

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

  async denyPendingRequest(requestId: string): Promise<{ redirectUrl: string }> {
    const pending = await this.consumeValidPendingRequest(requestId);
    const redirectUrl = new URL(pending.redirectUri);
    redirectUrl.searchParams.set('error', 'access_denied');
    redirectUrl.searchParams.set('iss', this.settings.issuerUrl);
    if (pending.state !== undefined) redirectUrl.searchParams.set('state', pending.state);
    return { redirectUrl: redirectUrl.toString() };
  }

  private async consumeValidPendingRequest(requestId: string) {
    const pending = await this.repository.consumePendingRequest(requestId);
    if (!pending || !this.isValidPendingRequest(pending)) {
      throw new OAuthProblem('invalid_request', 'Authorization request is invalid or expired');
    }
    return pending;
  }

  private isValidPendingRequest(pending: { expiresAt: string; resource: string; scopes: readonly string[] }): boolean {
    return (
      Date.parse(pending.expiresAt) > Date.now() &&
      pending.resource === this.settings.mcpResourceUrl &&
      canonicalScopes(pending.scopes) !== undefined
    );
  }
}
