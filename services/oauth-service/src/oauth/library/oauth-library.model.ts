import { Inject, Injectable } from '@nestjs/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import { OAUTH_CLIENT_RESOLVER, type OAuthClientResolver } from '../shared/oauth-client';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  canonicalScopes,
  OAUTH_GRANTS,
  REFRESH_TOKEN_TTL_SECONDS,
} from '../shared/oauth.constants';
import { randomToken, sha256Hex } from '../shared/oauth-crypto';
import { OAuthSettings } from '../shared/oauth-settings';

interface LibraryClient {
  id: string;
  name?: string;
  redirectUris: string[];
  grants: string[];
}

interface LibraryUser {
  userId: string;
  tenantId: string;
  grantId?: string;
  resource?: string;
}

interface LibraryAuthorizationCode {
  authorizationCode: string;
  expiresAt: Date;
  redirectUri: string;
  scope?: string[];
  codeChallenge?: string;
  codeChallengeMethod?: string;
}

interface LibraryToken {
  accessToken: string;
  accessTokenExpiresAt?: Date;
  refreshToken?: string;
  refreshTokenExpiresAt?: Date;
  scope?: string[];
  tokenHash?: string;
  grantId?: string;
}

@Injectable()
export class OAuthLibraryModel {
  constructor(
    @Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository,
    @Inject(OAUTH_CLIENT_RESOLVER) private readonly clients: OAuthClientResolver,
    private readonly settings: OAuthSettings,
  ) {}

  async getClient(clientId: string, clientSecret?: string): Promise<LibraryClient | undefined> {
    if (clientSecret) return undefined;
    const client = await this.clients.resolveClient(clientId);
    if (!client) return undefined;
    return {
      id: client.clientId,
      name: client.clientName,
      redirectUris: client.redirectUris,
      grants: [...client.grantTypes],
    };
  }

  validateRedirectUri(redirectUri: string, client: LibraryClient): boolean {
    return client.redirectUris.includes(redirectUri);
  }

  validateScope(_user: LibraryUser, _client: LibraryClient, scope?: string[]): string[] | undefined {
    return canonicalScopes(scope);
  }

  generateAccessToken(): Promise<string> {
    return Promise.resolve(randomToken());
  }

  generateRefreshToken(): Promise<string> {
    return Promise.resolve(randomToken());
  }

  async saveAuthorizationCode(
    code: LibraryAuthorizationCode,
    client: LibraryClient,
    user: LibraryUser,
  ): Promise<Record<string, unknown>> {
    const scopes = canonicalScopes(code.scope);
    if (!scopes || !user.userId || !user.tenantId || user.resource !== this.settings.mcpResourceUrl) {
      throw new OAuth2Server.InvalidGrantError('Invalid grant: authorization context is invalid');
    }
    if (!code.codeChallenge) {
      throw new OAuth2Server.InvalidGrantError('Invalid grant: authorization code is missing PKCE challenge');
    }
    const grant = await this.repository.upsertGrant({
      userId: user.userId,
      tenantId: user.tenantId,
      clientId: client.id,
      clientName: client.name ?? client.id,
      resource: user.resource,
      scopes,
      now: new Date().toISOString(),
    });
    await this.repository.putAuthorizationCode(sha256Hex(code.authorizationCode), {
      grantId: grant.grantId,
      clientId: client.id,
      userId: user.userId,
      tenantId: user.tenantId,
      redirectUri: code.redirectUri,
      codeChallenge: code.codeChallenge,
      codeChallengeMethod: 'S256',
      resource: user.resource,
      scopes,
      expiresAt: code.expiresAt.toISOString(),
    });
    return { ...code, scope: scopes, client, user: { ...user, grantId: grant.grantId } };
  }

  async getAuthorizationCode(authorizationCode: string): Promise<Record<string, unknown> | undefined> {
    const record = await this.repository.getAuthorizationCode(sha256Hex(authorizationCode));
    if (!record) return undefined;
    if (Date.parse(record.expiresAt) <= Date.now()) return undefined;
    if (record.resource !== this.settings.mcpResourceUrl) return undefined;
    const grant = await this.repository.getGrant(record.userId, record.grantId);
    if (!grant || grant.status !== 'active') return undefined;
    return {
      authorizationCode,
      expiresAt: new Date(record.expiresAt),
      redirectUri: record.redirectUri,
      scope: record.scopes,
      codeChallenge: record.codeChallenge,
      codeChallengeMethod: record.codeChallengeMethod,
      client: { id: record.clientId, grants: [...OAUTH_GRANTS] },
      user: {
        userId: record.userId,
        tenantId: record.tenantId,
        grantId: record.grantId,
        resource: record.resource,
      },
    };
  }

  async revokeAuthorizationCode(code: LibraryAuthorizationCode): Promise<boolean> {
    return this.repository.consumeAuthorizationCode(sha256Hex(code.authorizationCode));
  }

  async saveToken(token: LibraryToken, client: LibraryClient, user: LibraryUser): Promise<Record<string, unknown>> {
    const scopes = canonicalScopes(token.scope);
    if (!scopes || !user.grantId || !user.userId || !user.tenantId || user.resource !== this.settings.mcpResourceUrl) {
      throw new OAuth2Server.InvalidGrantError('Invalid grant: token context is invalid');
    }
    if (!token.refreshToken) {
      throw new OAuth2Server.ServerError('Server error: refresh token was not generated');
    }
    const now = new Date();
    const accessTokenExpiresAt =
      token.accessTokenExpiresAt ?? new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000);
    const refreshTokenExpiresAt =
      token.refreshTokenExpiresAt ?? new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000);
    const saved = await this.repository.saveTokenPair({
      access: {
        hash: sha256Hex(token.accessToken),
        record: {
          grantId: user.grantId,
          clientId: client.id,
          userId: user.userId,
          tenantId: user.tenantId,
          resource: user.resource,
          scopes,
          expiresAt: accessTokenExpiresAt.toISOString(),
        },
      },
      refresh: {
        hash: sha256Hex(token.refreshToken),
        record: {
          grantId: user.grantId,
          clientId: client.id,
          userId: user.userId,
          tenantId: user.tenantId,
          resource: user.resource,
          scopes,
          expiresAt: refreshTokenExpiresAt.toISOString(),
          status: 'active',
          createdAt: now.toISOString(),
        },
      },
      now: now.toISOString(),
    });
    if (!saved) throw new OAuth2Server.InvalidGrantError('Invalid grant: grant is not active');
    return {
      ...token,
      scope: scopes,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
      client,
      user,
    };
  }

  async getRefreshToken(refreshToken: string): Promise<Record<string, unknown> | undefined> {
    const tokenHash = sha256Hex(refreshToken);
    const record = await this.repository.getRefreshToken(tokenHash);
    if (!record) return undefined;
    if (Date.parse(record.expiresAt) <= Date.now()) return undefined;
    if (record.status !== 'active') {
      await this.repository.revokeGrant(record.userId, record.grantId, new Date().toISOString());
      return undefined;
    }
    const grant = await this.repository.getGrant(record.userId, record.grantId);
    if (!grant || grant.status !== 'active') return undefined;
    if (record.resource !== this.settings.mcpResourceUrl) return undefined;
    return {
      refreshToken,
      refreshTokenExpiresAt: new Date(record.expiresAt),
      scope: record.scopes,
      client: { id: record.clientId, grants: [...OAUTH_GRANTS] },
      user: {
        userId: record.userId,
        tenantId: record.tenantId,
        grantId: record.grantId,
        resource: record.resource,
      },
      tokenHash,
      grantId: record.grantId,
    };
  }

  async revokeToken(token: LibraryToken & { user: LibraryUser; grantId?: string }): Promise<boolean> {
    const tokenHash = token.tokenHash ?? (token.refreshToken ? sha256Hex(token.refreshToken) : undefined);
    const grantId = token.grantId ?? token.user.grantId;
    if (!tokenHash || !grantId) return false;
    const now = new Date().toISOString();
    const rotated = await this.repository.rotateRefreshToken(tokenHash, now);
    if (!rotated) {
      await this.repository.revokeGrant(token.user.userId, grantId, now);
      return false;
    }
    return true;
  }

  async getAccessToken(accessToken: string): Promise<Record<string, unknown> | undefined> {
    const record = await this.repository.getAccessToken(sha256Hex(accessToken));
    if (!record) return undefined;
    if (Date.parse(record.expiresAt) <= Date.now()) return undefined;
    const grant = await this.repository.getGrant(record.userId, record.grantId);
    if (!grant || grant.status !== 'active') return undefined;
    return {
      accessToken,
      accessTokenExpiresAt: new Date(record.expiresAt),
      scope: record.scopes,
      client: { id: record.clientId, grants: [...OAUTH_GRANTS] },
      user: {
        userId: record.userId,
        tenantId: record.tenantId,
        grantId: record.grantId,
        resource: record.resource,
      },
    };
  }
}
