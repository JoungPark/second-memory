import type { OAuthGrantType, OAuthScope } from '../shared/oauth.constants';

export const OAUTH_REPOSITORY = Symbol('OAUTH_REPOSITORY');

export interface PendingAuthorizationRequest {
  requestId: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  resource: string;
  scopes: OAuthScope[];
  state?: string;
  expiresAt: string;
}

export interface AuthorizationCodeRecord {
  grantId?: string;
  clientId: string;
  clientName: string;
  userId: string;
  tenantId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  resource: string;
  scopes: OAuthScope[];
  expiresAt: string;
}

export interface GrantRecord {
  grantId: string;
  userId: string;
  tenantId: string;
  clientId: string;
  clientName: string;
  resource: string;
  scopes: OAuthScope[];
  status: 'active' | 'revoked';
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
}

export interface AuthorizationGrantInput {
  userId: string;
  tenantId: string;
  clientId: string;
  clientName: string;
  resource: string;
  scopes: OAuthScope[];
}

export interface SaveAuthorizationTokensInput {
  boundGrantId?: string;
  grant: AuthorizationGrantInput;
  access: { hash: string; record: Omit<AccessTokenRecord, 'grantId'> };
  refresh: { hash: string; record: Omit<RefreshTokenRecord, 'grantId'> };
  now: string;
}

export interface AccessTokenRecord {
  grantId: string;
  clientId: string;
  userId: string;
  tenantId: string;
  resource: string;
  scopes: OAuthScope[];
  expiresAt: string;
}

export interface RefreshTokenRecord extends AccessTokenRecord {
  status: 'active' | 'rotated' | 'revoked';
  createdAt: string;
  rotatedAt?: string;
}

export interface DcrClientRecord {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  grantTypes: OAuthGrantType[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none';
  source: 'dcr';
  createdAt: string;
}

export interface OAuthRepository {
  putPendingRequest(request: PendingAuthorizationRequest): Promise<void>;
  getPendingRequest(requestId: string): Promise<PendingAuthorizationRequest | undefined>;
  consumePendingRequest(requestId: string): Promise<PendingAuthorizationRequest | undefined>;
  putAuthorizationCode(codeHash: string, code: AuthorizationCodeRecord): Promise<void>;
  getAuthorizationCode(codeHash: string): Promise<AuthorizationCodeRecord | undefined>;
  consumeAuthorizationCode(codeHash: string): Promise<boolean>;
  findActiveGrant(userId: string, clientId: string, resource: string): Promise<GrantRecord | undefined>;
  getGrant(userId: string, grantId: string): Promise<GrantRecord | undefined>;
  listGrants(userId: string): Promise<GrantRecord[]>;
  revokeGrant(userId: string, grantId: string, now: string): Promise<boolean>;
  saveAuthorizationTokens(input: SaveAuthorizationTokensInput): Promise<boolean>;
  saveTokenPair(input: {
    access: { hash: string; record: AccessTokenRecord };
    refresh: { hash: string; record: RefreshTokenRecord };
    now: string;
  }): Promise<boolean>;
  getAccessToken(tokenHash: string): Promise<AccessTokenRecord | undefined>;
  deleteAccessToken(tokenHash: string): Promise<boolean>;
  getRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | undefined>;
  rotateRefreshToken(tokenHash: string, now: string): Promise<boolean>;
  getDcrClient(clientId: string): Promise<DcrClientRecord | undefined>;
  putDcrClient(client: DcrClientRecord): Promise<void>;
  consumeDcrQuota(ipHash: string, nowMs: number, limit: number, windowSeconds: number): Promise<boolean>;
}
