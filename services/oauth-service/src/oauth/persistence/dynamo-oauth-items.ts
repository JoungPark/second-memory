import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import {
  canonicalScopes,
  OAUTH_GRANTS,
  OAUTH_RESPONSE_TYPES,
  type OAuthGrantType,
  type OAuthScope,
} from '../shared/oauth.constants';
import { sha256Base64Url } from '../shared/oauth-crypto';
import type {
  AccessTokenRecord,
  AuthorizationCodeRecord,
  DcrClientRecord,
  GrantRecord,
  PendingAuthorizationRequest,
  RefreshTokenRecord,
} from './oauth-repository';

type Item = Record<string, AttributeValue>;

const PARTITION = 'pk';
const SORT = 'sk';

export const pendingRequestKey = (requestId: string) => ({
  [PARTITION]: { S: `OAUTHREQ#${requestId}` },
  [SORT]: { S: 'REQ' },
});

export const authorizationCodeKey = (codeHash: string) => ({
  [PARTITION]: { S: `OAUTHCODE#${codeHash}` },
  [SORT]: { S: 'CODE' },
});

export const accessTokenKey = (tokenHash: string) => ({
  [PARTITION]: { S: `OAUTHACCESS#${tokenHash}` },
  [SORT]: { S: 'TOKEN' },
});

export const refreshTokenKey = (tokenHash: string) => ({
  [PARTITION]: { S: `OAUTHREFRESH#${tokenHash}` },
  [SORT]: { S: 'TOKEN' },
});

export const grantKey = (userId: string, grantId: string) => ({
  [PARTITION]: { S: `USER#${userId}` },
  [SORT]: { S: `OAUTHGRANT#${grantId}` },
});

export const activeGrantKey = (userId: string, clientId: string, resource: string) => ({
  [PARTITION]: { S: `USER#${userId}` },
  [SORT]: { S: `OAUTHACTIVE#${sha256Base64Url(`${clientId}\n${resource}`)}` },
});

export function encodeActiveGrant(userId: string, clientId: string, resource: string, grantId: string): Item {
  return { ...activeGrantKey(userId, clientId, resource), grantId: { S: grantId } };
}

export const dcrClientKey = (clientId: string) => ({
  [PARTITION]: { S: `OAUTHCLIENT#${clientId}` },
  [SORT]: { S: 'CLIENT' },
});

export const dcrRateKey = (ipHash: string, windowStart: number) => ({
  [PARTITION]: { S: `DCRRATE#${ipHash}#${windowStart}` },
  [SORT]: { S: 'RATE' },
});

export function encodePendingRequest(record: PendingAuthorizationRequest): Item {
  return {
    ...pendingRequestKey(record.requestId),
    clientId: { S: record.clientId },
    clientName: { S: record.clientName },
    redirectUri: { S: record.redirectUri },
    codeChallenge: { S: record.codeChallenge },
    codeChallengeMethod: { S: record.codeChallengeMethod },
    resource: { S: record.resource },
    scopes: { S: record.scopes.join(' ') },
    ...(record.state === undefined ? {} : { state: { S: record.state } }),
    expiresAt: { S: record.expiresAt },
    ttl: { N: String(ttlSeconds(record.expiresAt)) },
  };
}

export function decodePendingRequest(item: Item): PendingAuthorizationRequest {
  return {
    requestId: requiredString(item, 'pk').replace(/^OAUTHREQ#/, ''),
    clientId: requiredString(item, 'clientId'),
    clientName: requiredString(item, 'clientName'),
    redirectUri: requiredString(item, 'redirectUri'),
    codeChallenge: requiredString(item, 'codeChallenge'),
    codeChallengeMethod: 'S256',
    resource: requiredString(item, 'resource'),
    scopes: requiredScopes(item),
    state: optionalString(item, 'state'),
    expiresAt: requiredString(item, 'expiresAt'),
  };
}

export function encodeAuthorizationCode(record: AuthorizationCodeRecord): Item {
  return {
    ...(record.grantId === undefined ? {} : { grantId: { S: record.grantId } }),
    clientId: { S: record.clientId },
    clientName: { S: record.clientName },
    userId: { S: record.userId },
    tenantId: { S: record.tenantId },
    redirectUri: { S: record.redirectUri },
    codeChallenge: { S: record.codeChallenge },
    codeChallengeMethod: { S: record.codeChallengeMethod },
    resource: { S: record.resource },
    scopes: { S: record.scopes.join(' ') },
    expiresAt: { S: record.expiresAt },
    ttl: { N: String(ttlSeconds(record.expiresAt)) },
  };
}

export function decodeAuthorizationCode(item: Item): AuthorizationCodeRecord {
  const grantId = optionalString(item, 'grantId');
  return {
    ...(grantId === undefined ? {} : { grantId }),
    clientId: requiredString(item, 'clientId'),
    clientName: requiredString(item, 'clientName'),
    userId: requiredString(item, 'userId'),
    tenantId: requiredString(item, 'tenantId'),
    redirectUri: requiredString(item, 'redirectUri'),
    codeChallenge: requiredString(item, 'codeChallenge'),
    codeChallengeMethod: 'S256',
    resource: requiredString(item, 'resource'),
    scopes: requiredScopes(item),
    expiresAt: requiredString(item, 'expiresAt'),
  };
}

export function encodeAccessToken(record: AccessTokenRecord): Item {
  return {
    grantId: { S: record.grantId },
    clientId: { S: record.clientId },
    userId: { S: record.userId },
    tenantId: { S: record.tenantId },
    resource: { S: record.resource },
    scopes: { S: record.scopes.join(' ') },
    expiresAt: { S: record.expiresAt },
    ttl: { N: String(ttlSeconds(record.expiresAt)) },
  };
}

export function decodeAccessToken(item: Item): AccessTokenRecord {
  return {
    grantId: requiredString(item, 'grantId'),
    clientId: requiredString(item, 'clientId'),
    userId: requiredString(item, 'userId'),
    tenantId: requiredString(item, 'tenantId'),
    resource: requiredString(item, 'resource'),
    scopes: requiredScopes(item),
    expiresAt: requiredString(item, 'expiresAt'),
  };
}

export function encodeRefreshToken(record: RefreshTokenRecord): Item {
  return {
    ...encodeAccessToken(record),
    status: { S: record.status },
    createdAt: { S: record.createdAt },
    ...(record.rotatedAt === undefined ? {} : { rotatedAt: { S: record.rotatedAt } }),
  };
}

export function decodeRefreshToken(item: Item): RefreshTokenRecord {
  const status = requiredString(item, 'status');
  if (status !== 'active' && status !== 'rotated' && status !== 'revoked') {
    throw new Error('Invalid refresh token record');
  }
  return {
    ...decodeAccessToken(item),
    status,
    createdAt: requiredString(item, 'createdAt'),
    rotatedAt: optionalString(item, 'rotatedAt'),
  };
}

export function encodeGrant(record: GrantRecord): Item {
  return {
    ...grantKey(record.userId, record.grantId),
    clientId: { S: record.clientId },
    clientName: { S: record.clientName },
    tenantId: { S: record.tenantId },
    resource: { S: record.resource },
    scopes: { S: record.scopes.join(' ') },
    status: { S: record.status },
    createdAt: { S: record.createdAt },
    updatedAt: { S: record.updatedAt },
    ...(record.lastUsedAt === undefined ? {} : { lastUsedAt: { S: record.lastUsedAt } }),
    ...(record.revokedAt === undefined ? {} : { revokedAt: { S: record.revokedAt } }),
  };
}

export function decodeGrant(item: Item): GrantRecord {
  const status = requiredString(item, 'status');
  if (status !== 'active' && status !== 'revoked') throw new Error('Invalid grant record');
  return {
    grantId: requiredString(item, 'sk').replace(/^OAUTHGRANT#/, ''),
    userId: requiredString(item, 'pk').replace(/^USER#/, ''),
    tenantId: requiredString(item, 'tenantId'),
    clientId: requiredString(item, 'clientId'),
    clientName: requiredString(item, 'clientName'),
    resource: requiredString(item, 'resource'),
    scopes: requiredScopes(item),
    status,
    createdAt: requiredString(item, 'createdAt'),
    updatedAt: requiredString(item, 'updatedAt'),
    lastUsedAt: optionalString(item, 'lastUsedAt'),
    revokedAt: optionalString(item, 'revokedAt'),
  };
}

export function encodeDcrClient(record: DcrClientRecord): Item {
  return {
    ...dcrClientKey(record.clientId),
    clientName: { S: record.clientName },
    redirectUris: { L: record.redirectUris.map((uri) => ({ S: uri })) },
    grantTypes: { S: record.grantTypes.join(' ') },
    responseTypes: { S: record.responseTypes.join(' ') },
    tokenEndpointAuthMethod: { S: record.tokenEndpointAuthMethod },
    source: { S: record.source },
    createdAt: { S: record.createdAt },
  };
}

export function decodeDcrClient(item: Item): DcrClientRecord {
  const grantTypes = requiredString(item, 'grantTypes').split(/\s+/).filter(Boolean);
  if (
    grantTypes.length === 0 ||
    grantTypes.some((grant) => !OAUTH_GRANTS.includes(grant as OAuthGrantType)) ||
    !grantTypes.includes('authorization_code')
  ) {
    throw new Error('Invalid OAuth client grants');
  }
  const responseTypes = requiredString(item, 'responseTypes').split(/\s+/).filter(Boolean);
  if (responseTypes.length === 0 || responseTypes.some((type) => !OAUTH_RESPONSE_TYPES.includes(type as 'code'))) {
    throw new Error('Invalid OAuth client response types');
  }
  const redirectUris = requiredStringList(item, 'redirectUris');
  if (redirectUris.length === 0) throw new Error('Invalid OAuth client redirect URIs');
  return {
    clientId: requiredString(item, 'pk').replace(/^OAUTHCLIENT#/, ''),
    clientName: requiredString(item, 'clientName'),
    redirectUris,
    grantTypes: grantTypes as OAuthGrantType[],
    responseTypes,
    tokenEndpointAuthMethod: 'none',
    source: 'dcr',
    createdAt: requiredString(item, 'createdAt'),
  };
}

export function ttlSeconds(expiresAt: string): number {
  return Math.floor(Date.parse(expiresAt) / 1000);
}

function requiredString(item: Item, name: string): string {
  const value = item[name]?.S;
  if (!value) throw new Error(`Invalid OAuth record: missing ${name}`);
  return value;
}

function optionalString(item: Item, name: string): string | undefined {
  return item[name]?.S;
}

function requiredScopes(item: Item): OAuthScope[] {
  const scopes = canonicalScopes(requiredString(item, 'scopes').split(/\s+/).filter(Boolean));
  if (!scopes) throw new Error('Invalid OAuth record: invalid scopes');
  return scopes;
}

function requiredStringList(item: Item, name: string): string[] {
  const list = item[name]?.L;
  if (!list) throw new Error(`Invalid OAuth record: missing ${name}`);
  const values: string[] = [];
  for (const entry of list) {
    if (!entry.S) throw new Error(`Invalid OAuth record: ${name}`);
    values.push(entry.S);
  }
  return values;
}
