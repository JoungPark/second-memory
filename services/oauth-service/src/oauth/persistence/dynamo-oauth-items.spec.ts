import {
  accessTokenKey,
  activeGrantKey,
  authorizationCodeKey,
  decodeAccessToken,
  decodeAuthorizationCode,
  decodeDcrClient,
  decodeGrant,
  decodePendingRequest,
  decodeRefreshToken,
  encodeAccessToken,
  encodeActiveGrant,
  encodeAuthorizationCode,
  encodeDcrClient,
  encodeGrant,
  encodePendingRequest,
  encodeRefreshToken,
  grantKey,
  pendingRequestKey,
  refreshTokenKey,
  ttlSeconds,
} from './dynamo-oauth-items';
import type {
  AccessTokenRecord,
  AuthorizationCodeRecord,
  DcrClientRecord,
  GrantRecord,
  PendingAuthorizationRequest,
  RefreshTokenRecord,
} from './oauth-repository';

const now = '2026-12-29T00:00:00.000Z';
const expiresAt = '2026-12-29T00:15:00.000Z';
const grantId = 'grant-id';

const pending: PendingAuthorizationRequest = {
  requestId: 'request-id',
  clientId: 'https://client.example/metadata.json',
  clientName: 'Example AI',
  redirectUri: 'https://client.example/callback',
  codeChallenge: 'A'.repeat(43),
  codeChallengeMethod: 'S256',
  resource: 'https://mcp.example.test',
  scopes: ['memories:read', 'memories:write'],
  state: 'state',
  expiresAt,
};

const code: AuthorizationCodeRecord = {
  grantId,
  clientId: pending.clientId,
  clientName: pending.clientName,
  userId: 'user-id',
  tenantId: 'tenant-id',
  redirectUri: pending.redirectUri,
  codeChallenge: pending.codeChallenge,
  codeChallengeMethod: 'S256',
  resource: pending.resource,
  scopes: pending.scopes,
  expiresAt,
};

const access: AccessTokenRecord = {
  grantId,
  clientId: code.clientId,
  userId: code.userId,
  tenantId: code.tenantId,
  resource: code.resource,
  scopes: code.scopes,
  expiresAt,
};

const refresh: RefreshTokenRecord = {
  ...access,
  status: 'active',
  createdAt: now,
};

const grant: GrantRecord = {
  grantId,
  userId: code.userId,
  tenantId: code.tenantId,
  clientId: code.clientId,
  clientName: pending.clientName,
  resource: code.resource,
  scopes: code.scopes,
  status: 'active',
  createdAt: now,
  updatedAt: now,
};

const dcrClient: DcrClientRecord = {
  clientId: 'oauth_client',
  clientName: 'Registered Client',
  redirectUris: ['https://client.test/callback'],
  grantTypes: ['authorization_code', 'refresh_token'],
  responseTypes: ['code'],
  tokenEndpointAuthMethod: 'none',
  source: 'dcr',
  createdAt: now,
};

describe('OAuth DynamoDB item encoding', () => {
  it('stores hashed record keys and TTL expiry timestamps', () => {
    const ttl = String(ttlSeconds(expiresAt));
    expect(pendingRequestKey('id')).toMatchObject({
      pk: { S: 'OAUTHREQ#id' },
      sk: { S: 'REQ' },
    });
    expect(authorizationCodeKey('hash')).toMatchObject({
      pk: { S: 'OAUTHCODE#hash' },
      sk: { S: 'CODE' },
    });
    expect(accessTokenKey('hash')).toMatchObject({
      pk: { S: 'OAUTHACCESS#hash' },
      sk: { S: 'TOKEN' },
    });
    expect(refreshTokenKey('hash')).toMatchObject({
      pk: { S: 'OAUTHREFRESH#hash' },
      sk: { S: 'TOKEN' },
    });
    expect(encodePendingRequest(pending).ttl).toEqual({ N: ttl });
    expect(encodeAuthorizationCode(code).ttl).toEqual({ N: ttl });
    expect(encodeAccessToken(access).ttl).toEqual({ N: ttl });
    expect(encodeRefreshToken(refresh).ttl).toEqual({ N: ttl });
    expect(ttlSeconds(expiresAt)).toBe(Math.floor(Date.parse(expiresAt) / 1000));
  });

  it('round-trips OAuth records', () => {
    expect(decodePendingRequest(encodePendingRequest(pending))).toEqual(pending);
    expect(decodeAuthorizationCode(encodeAuthorizationCode(code))).toEqual(code);
    const unboundCode: AuthorizationCodeRecord = { ...code };
    delete unboundCode.grantId;
    expect(decodeAuthorizationCode(encodeAuthorizationCode(unboundCode))).toEqual(unboundCode);
    expect(decodeAccessToken(encodeAccessToken(access))).toEqual(access);
    expect(decodeRefreshToken(encodeRefreshToken(refresh))).toEqual(refresh);
    expect(decodeGrant(encodeGrant(grant))).toEqual(grant);
    expect(grantKey(grant.userId, grant.grantId)).toMatchObject({
      pk: { S: `USER#${grant.userId}` },
      sk: { S: `OAUTHGRANT#${grant.grantId}` },
    });
    expect(activeGrantKey(grant.userId, grant.clientId, grant.resource).sk.S).toMatch(/^OAUTHACTIVE#/);
    expect(encodeActiveGrant(grant.userId, grant.clientId, grant.resource, grant.grantId)).toMatchObject({
      pk: { S: `USER#${grant.userId}` },
      grantId: { S: grant.grantId },
    });
    expect(decodeDcrClient(encodeDcrClient(dcrClient))).toEqual(dcrClient);
  });
});
