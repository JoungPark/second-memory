import { createHash, randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureHttp } from '../app-http';
import { AppModule } from '../app.module';
import { OAuthAuthorizationService } from './authorization/oauth-authorization.service';
import { CIMD_LOADER, type CimdLoader } from './clients/cimd-loader';
import {
  OAUTH_REPOSITORY,
  type AccessTokenRecord,
  type AuthorizationCodeRecord,
  type DcrClientRecord,
  type GrantRecord,
  type OAuthRepository,
  type PendingAuthorizationRequest,
  type RefreshTokenRecord,
  type SaveAuthorizationTokensInput,
} from './persistence/oauth-repository';
import { canonicalScopes } from './shared/oauth.constants';
import { sha256Hex } from './shared/oauth-crypto';
import { OAuthProblem } from './shared/oauth-errors';

const ISSUER = 'https://oauth.example.test';
const RESOURCE = 'https://mcp.example.test';
const CONSENT = 'https://app.example.test/oauth/consent';
const CIMD_CLIENT_ID = 'https://client.example/metadata.json';
const REDIRECT_URI = 'https://client.example/callback';
const ACCOUNT = {
  userId: '11111111-1111-4111-8111-111111111111',
  tenantId: '22222222-2222-4222-8222-222222222222',
};

class InMemoryOAuthRepository implements OAuthRepository {
  readonly pending = new Map<string, PendingAuthorizationRequest>();
  readonly codes = new Map<string, AuthorizationCodeRecord>();
  readonly grants = new Map<string, GrantRecord>();
  readonly activeGrants = new Map<string, string>();
  readonly accessTokens = new Map<string, AccessTokenRecord>();
  readonly refreshTokens = new Map<string, RefreshTokenRecord>();
  readonly clients = new Map<string, DcrClientRecord>();
  readonly quota = new Map<string, number>();

  async putPendingRequest(record: PendingAuthorizationRequest): Promise<void> {
    this.pending.set(record.requestId, record);
  }

  async consumePendingRequest(requestId: string): Promise<PendingAuthorizationRequest | undefined> {
    const record = this.pending.get(requestId);
    this.pending.delete(requestId);
    return record;
  }

  async putAuthorizationCode(codeHash: string, code: AuthorizationCodeRecord): Promise<void> {
    if (this.codes.has(codeHash)) throw new Error('Duplicate authorization code');
    this.codes.set(codeHash, code);
  }

  async getAuthorizationCode(codeHash: string): Promise<AuthorizationCodeRecord | undefined> {
    return this.codes.get(codeHash);
  }

  async consumeAuthorizationCode(codeHash: string): Promise<boolean> {
    return this.codes.delete(codeHash);
  }

  async findActiveGrant(userId: string, clientId: string, resource: string): Promise<GrantRecord | undefined> {
    const grantId = this.activeGrants.get(`${userId}:${clientId}:${resource}`);
    if (!grantId) return undefined;
    const grant = this.grants.get(`${userId}:${grantId}`);
    if (!grant || grant.status !== 'active' || grant.clientId !== clientId || grant.resource !== resource) {
      return undefined;
    }
    return grant;
  }

  async getGrant(userId: string, grantId: string): Promise<GrantRecord | undefined> {
    return this.grants.get(`${userId}:${grantId}`);
  }

  async listGrants(userId: string): Promise<GrantRecord[]> {
    return [...this.grants.values()].filter((grant) => grant.userId === userId);
  }

  async revokeGrant(userId: string, grantId: string, now: string): Promise<boolean> {
    const grant = this.grants.get(`${userId}:${grantId}`);
    if (!grant) return false;
    grant.status = 'revoked';
    grant.revokedAt = now;
    grant.updatedAt = now;
    const claimKey = `${userId}:${grant.clientId}:${grant.resource}`;
    if (this.activeGrants.get(claimKey) === grantId) this.activeGrants.delete(claimKey);
    return true;
  }

  async saveAuthorizationTokens(input: SaveAuthorizationTokensInput): Promise<boolean> {
    const { grant: grantInput } = input;
    const claimKey = `${grantInput.userId}:${grantInput.clientId}:${grantInput.resource}`;
    let grantId = input.boundGrantId;
    if (grantId !== undefined) {
      const grant = this.grants.get(`${grantInput.userId}:${grantId}`);
      if (
        !grant ||
        grant.status !== 'active' ||
        grant.clientId !== grantInput.clientId ||
        grant.resource !== grantInput.resource
      ) {
        return false;
      }
    } else {
      const claimedGrantId = this.activeGrants.get(claimKey);
      if (claimedGrantId !== undefined) {
        const claimed = this.grants.get(`${grantInput.userId}:${claimedGrantId}`);
        if (
          claimed &&
          claimed.status === 'active' &&
          claimed.clientId === grantInput.clientId &&
          claimed.resource === grantInput.resource
        ) {
          grantId = claimedGrantId;
        } else {
          this.activeGrants.delete(claimKey);
        }
      }
      if (grantId === undefined) {
        if (this.accessTokens.has(input.access.hash) || this.refreshTokens.has(input.refresh.hash)) return false;
        grantId = randomBytes(16).toString('hex');
        const record: GrantRecord = {
          grantId,
          userId: grantInput.userId,
          tenantId: grantInput.tenantId,
          clientId: grantInput.clientId,
          clientName: grantInput.clientName,
          resource: grantInput.resource,
          scopes: grantInput.scopes,
          status: 'active',
          createdAt: input.now,
          updatedAt: input.now,
          lastUsedAt: input.now,
        };
        this.grants.set(`${record.userId}:${record.grantId}`, record);
        this.activeGrants.set(claimKey, grantId);
        this.setAuthorizationTokens(input, grantId);
        return true;
      }
    }
    const existing = this.grants.get(`${grantInput.userId}:${grantId}`);
    if (!existing || existing.status !== 'active') return false;
    if (this.accessTokens.has(input.access.hash) || this.refreshTokens.has(input.refresh.hash)) return false;
    existing.scopes = canonicalScopes([...existing.scopes, ...grantInput.scopes]) ?? grantInput.scopes;
    existing.clientName = grantInput.clientName;
    existing.updatedAt = input.now;
    existing.lastUsedAt = input.now;
    this.setAuthorizationTokens(input, grantId);
    return true;
  }

  private setAuthorizationTokens(input: SaveAuthorizationTokensInput, grantId: string): void {
    this.accessTokens.set(input.access.hash, { ...input.access.record, grantId });
    this.refreshTokens.set(input.refresh.hash, { ...input.refresh.record, grantId });
  }

  async saveTokenPair(input: {
    access: { hash: string; record: AccessTokenRecord };
    refresh: { hash: string; record: RefreshTokenRecord };
    now: string;
  }): Promise<boolean> {
    const grant = this.grants.get(`${input.refresh.record.userId}:${input.refresh.record.grantId}`);
    if (!grant || grant.status !== 'active') return false;
    if (this.accessTokens.has(input.access.hash) || this.refreshTokens.has(input.refresh.hash)) return false;
    this.accessTokens.set(input.access.hash, input.access.record);
    this.refreshTokens.set(input.refresh.hash, input.refresh.record);
    grant.lastUsedAt = input.now;
    return true;
  }

  async getAccessToken(tokenHash: string): Promise<AccessTokenRecord | undefined> {
    return this.accessTokens.get(tokenHash);
  }

  async deleteAccessToken(tokenHash: string): Promise<boolean> {
    return this.accessTokens.delete(tokenHash);
  }

  async getRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | undefined> {
    return this.refreshTokens.get(tokenHash);
  }

  async rotateRefreshToken(tokenHash: string, now: string): Promise<boolean> {
    const token = this.refreshTokens.get(tokenHash);
    if (!token || token.status !== 'active') return false;
    token.status = 'rotated';
    token.rotatedAt = now;
    return true;
  }

  async getDcrClient(clientId: string): Promise<DcrClientRecord | undefined> {
    return this.clients.get(clientId);
  }

  async putDcrClient(client: DcrClientRecord): Promise<void> {
    this.clients.set(client.clientId, client);
  }

  async consumeDcrQuota(ipHash: string, nowMs: number, limit: number, windowSeconds: number): Promise<boolean> {
    const windowStart = Math.floor(nowMs / (windowSeconds * 1000)) * windowSeconds;
    const key = `${ipHash}:${windowStart}`;
    const count = (this.quota.get(key) ?? 0) + 1;
    this.quota.set(key, count);
    return count <= limit;
  }
}

interface TestContext {
  app: INestApplication;
  http: ReturnType<INestApplication['getHttpServer']>;
  repository: InMemoryOAuthRepository;
  authorization: OAuthAuthorizationService;
  loader: jest.Mock;
}

const previousEnvironment = process.env;
const cimdMetadata = new Map<string, unknown>([
  [
    CIMD_CLIENT_ID,
    {
      client_id: CIMD_CLIENT_ID,
      client_name: 'Example AI',
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  ],
]);

async function boot(): Promise<TestContext> {
  const repository = new InMemoryOAuthRepository();
  const loader: jest.Mock = jest.fn(async (clientId: string) => {
    if (!cimdMetadata.has(clientId)) throw new Error('Not found');
    return cimdMetadata.get(clientId);
  });
  const module = await Test.createTestingModule({ imports: [AppModule.forProfile('public')] })
    .overrideProvider(OAUTH_REPOSITORY)
    .useValue(repository)
    .overrideProvider(CIMD_LOADER)
    .useValue({ load: loader } satisfies CimdLoader)
    .compile();
  const app = module.createNestApplication();
  configureHttp(app, 'public', ['https://app.example.test']);
  await app.init();
  return {
    app,
    http: app.getHttpServer(),
    repository,
    authorization: app.get(OAuthAuthorizationService),
    loader,
  };
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function authorizeQuery(overrides: Record<string, string | undefined> = {}) {
  const { challenge } = pkce();
  return {
    client_id: CIMD_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: RESOURCE,
    scope: 'memories:read memories:write',
    state: 'state-123',
    ...overrides,
  };
}

async function startAuthorization(
  context: TestContext,
  overrides: Record<string, string | undefined> = {},
): Promise<{ verifier: string; requestId: string; codeChallenge: string }> {
  const { verifier, challenge } = pkce();
  const response = await request(context.http)
    .get('/oauth/authorize')
    .query(authorizeQuery({ code_challenge: challenge, ...overrides }))
    .expect(302);
  const location = new URL(response.headers.location);
  const requestId = location.searchParams.get('request_id');
  expect(requestId).toBeTruthy();
  return { verifier, requestId: requestId ?? '', codeChallenge: challenge };
}

async function approveAndGetCode(
  context: TestContext,
  overrides: Record<string, string | undefined> = {},
): Promise<{ code: string; verifier: string; redirectUri: string }> {
  const { verifier, requestId } = await startAuthorization(context, overrides);
  const { redirectUrl } = await context.authorization.approvePendingRequest(requestId, ACCOUNT);
  const url = new URL(redirectUrl);
  expect(url.searchParams.get('state')).toBe(overrides.state ?? 'state-123');
  expect(url.searchParams.get('iss')).toBe(ISSUER);
  const code = url.searchParams.get('code');
  expect(code).toBeTruthy();
  return { code: code ?? '', verifier, redirectUri: overrides.redirect_uri ?? REDIRECT_URI };
}

function exchangeCode(
  context: TestContext,
  input: { code: string; verifier: string; clientId?: string; redirectUri?: string; resource?: string },
  expectStatus = 200,
) {
  return request(context.http)
    .post('/oauth/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code: input.code,
      redirect_uri: input.redirectUri ?? REDIRECT_URI,
      code_verifier: input.verifier,
      client_id: input.clientId ?? CIMD_CLIENT_ID,
      resource: input.resource ?? RESOURCE,
    })
    .expect(expectStatus);
}

describe('OAuth protocol endpoints', () => {
  let context: TestContext;

  beforeEach(async () => {
    process.env = {
      ...previousEnvironment,
      OAUTH_ISSUER_URL: ISSUER,
      OAUTH_MCP_RESOURCE_URL: RESOURCE,
      OAUTH_CONSENT_URL: CONSENT,
      OAUTH_DATA_TABLE_NAME: 'test-oauth-data',
    };
    context = await boot();
  });

  afterEach(async () => {
    await context.app.close();
    process.env = previousEnvironment;
    jest.restoreAllMocks();
  });

  it('publishes authorization server discovery metadata', async () => {
    const response = await request(context.http).get('/.well-known/oauth-authorization-server').expect(200);
    expect(response.body).toEqual({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      registration_endpoint: `${ISSUER}/oauth/register`,
      revocation_endpoint: `${ISSUER}/oauth/revoke`,
      scopes_supported: ['memories:read', 'memories:write'],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    });
  });

  it('does not expose OAuth protocol routes on the internal profile', async () => {
    const module = await Test.createTestingModule({ imports: [AppModule.forProfile('internal')] })
      .overrideProvider(OAUTH_REPOSITORY)
      .useValue(new InMemoryOAuthRepository())
      .compile();
    const app = module.createNestApplication();
    configureHttp(app, 'internal', []);
    await app.init();
    try {
      await request(app.getHttpServer()).get('/.well-known/oauth-authorization-server').expect(404);
      await request(app.getHttpServer()).post('/oauth/token').type('form').send({}).expect(404);
      await request(app.getHttpServer()).post('/oauth/register').send({}).expect(404);
      await request(app.getHttpServer()).post('/oauth/revoke').type('form').send({}).expect(404);
    } finally {
      await app.close();
    }
  });

  describe('client registration', () => {
    it('registers public clients through DCR without issuing a secret', async () => {
      const response = await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '198.51.100.10')
        .send({
          client_name: 'Test Client',
          redirect_uris: ['https://client.test/callback', 'http://127.0.0.1:4321/callback'],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        })
        .expect(201);
      expect(response.body).toMatchObject({
        client_name: 'Test Client',
        redirect_uris: ['https://client.test/callback', 'http://127.0.0.1:4321/callback'],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      });
      expect(typeof response.body.client_id).toBe('string');
      expect(typeof response.body.client_id_issued_at).toBe('number');
      expect(response.body).not.toHaveProperty('client_secret');
      expect(context.repository.clients.has(response.body.client_id)).toBe(true);

      const clientId = response.body.client_id as string;
      const redirectUri = 'https://client.test/callback';
      const { code, verifier } = await approveAndGetCode(context, {
        client_id: clientId,
        redirect_uri: redirectUri,
      });
      const tokens = await exchangeCode(context, { code, verifier, clientId, redirectUri });
      expect(tokens.body.token_type).toBe('Bearer');
      expect(tokens.body.scope).toBe('memories:read memories:write');
      expect([...context.repository.grants.values()][0]).toMatchObject({
        clientId,
        clientName: 'Test Client',
      });
    });

    it('rejects confidential clients and invalid registration metadata', async () => {
      const base = {
        client_name: 'Bad Client',
        redirect_uris: ['https://client.test/callback'],
      };
      await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '198.51.100.11')
        .send({ ...base, token_endpoint_auth_method: 'client_secret_basic' })
        .expect(400, {
          error: 'invalid_client_metadata',
          error_description: 'Only public clients with token_endpoint_auth_method "none" are supported',
        });
      await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '198.51.100.12')
        .send({ ...base, grant_types: ['client_credentials'] })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_client_metadata'));
      await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '198.51.100.13')
        .send({ ...base, redirect_uris: ['http://client.test/callback'] })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_redirect_uri'));
      await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '198.51.100.14')
        .send({ ...base, redirect_uris: ['https://client.test/callback#fragment'] })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_redirect_uri'));
    });

    it('rate limits DCR per client address', async () => {
      for (let index = 0; index < 10; index++) {
        await request(context.http)
          .post('/oauth/register')
          .set('x-forwarded-for', '203.0.113.20')
          .send({
            client_name: `Client ${index}`,
            redirect_uris: [`https://client.test/callback/${index}`],
          })
          .expect(201);
      }
      const limited = await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '203.0.113.20')
        .send({ client_name: 'Too Many', redirect_uris: ['https://client.test/too-many'] })
        .expect(429);
      expect(limited.body.error).toBe('too_many_requests');
      expect(limited.headers['retry-after']).toBe('3600');

      await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '203.0.113.21')
        .send({ client_name: 'Other Address', redirect_uris: ['https://client.test/other'] })
        .expect(201);
    });
  });

  describe('authorization requests', () => {
    it('validates a CIMD client and redirects to the consent page with a pending request', async () => {
      const result = pkce();
      const response = await request(context.http)
        .get('/oauth/authorize')
        .query({
          client_id: CIMD_CLIENT_ID,
          redirect_uri: REDIRECT_URI,
          response_type: 'code',
          code_challenge: result.challenge,
          code_challenge_method: 'S256',
          resource: RESOURCE,
          scope: 'memories:write memories:read',
          state: 'opaque-state',
        })
        .expect(302);
      const location = new URL(response.headers.location);
      expect(`${location.origin}${location.pathname}`).toBe(CONSENT);
      const requestId = location.searchParams.get('request_id');
      expect(requestId).toBeTruthy();
      const pending = context.repository.pending.get(requestId ?? '');
      expect(pending).toMatchObject({
        clientId: CIMD_CLIENT_ID,
        clientName: 'Example AI',
        redirectUri: REDIRECT_URI,
        codeChallenge: result.challenge,
        codeChallengeMethod: 'S256',
        resource: RESOURCE,
        scopes: ['memories:read', 'memories:write'],
        state: 'opaque-state',
      });
      const pendingLifetime = Date.parse(pending?.expiresAt ?? '') - Date.now();
      expect(pendingLifetime).toBeGreaterThan(10 * 60 * 1000 - 5_000);
      expect(pendingLifetime).toBeLessThanOrEqual(10 * 60 * 1000);
      expect(context.loader).toHaveBeenCalledWith(CIMD_CLIENT_ID);
    });

    it('rejects invalid PKCE, redirect URI, resource, and scope parameters', async () => {
      const valid = authorizeQuery();
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, code_challenge: undefined })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_request'));
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, code_challenge_method: 'plain' })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_request'));
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, redirect_uri: 'https://attacker.example/callback' })
        .expect(400)
        .expect((response) => {
          expect(response.body.error).toBe('invalid_request');
          expect(response.headers.location).toBeUndefined();
        });
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, resource: 'https://other.example' })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_target'));
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, scope: 'memories:read admin' })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_scope'));
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, scope: undefined })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_scope'));
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, response_type: 'token' })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('unsupported_response_type'));
      await request(context.http)
        .get('/oauth/authorize')
        .query({ ...valid, client_id: 'unknown-client' })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_client'));
      expect(context.repository.pending.size).toBe(0);
    });

    it('rejects CIMD clients whose metadata fails validation', async () => {
      const invalidClientId = 'https://client.example/bad.json';
      cimdMetadata.set(invalidClientId, {
        client_id: invalidClientId,
        client_name: 'Bad AI',
        redirect_uris: ['https://client.example/callback'],
        token_endpoint_auth_method: 'client_secret_basic',
      });
      try {
        await request(context.http)
          .get('/oauth/authorize')
          .query({
            client_id: invalidClientId,
            redirect_uri: 'https://client.example/callback',
            response_type: 'code',
            code_challenge: pkce().challenge,
            code_challenge_method: 'S256',
            resource: RESOURCE,
            scope: 'memories:read',
          })
          .expect(400)
          .expect((response) => expect(response.body.error).toBe('invalid_client'));
      } finally {
        cimdMetadata.delete(invalidClientId);
      }
    });

    it('rejects an expired pending authorization request', async () => {
      const { requestId } = await startAuthorization(context);
      const pending = context.repository.pending.get(requestId);
      if (!pending) throw new Error('Missing pending request');
      pending.expiresAt = new Date(Date.now() - 1_000).toISOString();
      await expect(context.authorization.approvePendingRequest(requestId, ACCOUNT)).rejects.toMatchObject({
        error: 'invalid_request',
      });
    });
  });

  describe('authorization code exchange', () => {
    it('issues hashed opaque tokens and rejects code reuse', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      const storedCode = context.repository.codes.get(sha256Hex(code));
      const codeLifetime = Date.parse(storedCode?.expiresAt ?? '') - Date.now();
      expect(codeLifetime).toBeGreaterThan(60 * 1000 - 5_000);
      expect(codeLifetime).toBeLessThanOrEqual(60 * 1000);
      const response = await exchangeCode(context, { code, verifier });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers.pragma).toBe('no-cache');
      expect(response.body).toMatchObject({
        token_type: 'Bearer',
        scope: 'memories:read memories:write',
      });
      expect(response.body.expires_in).toBeGreaterThanOrEqual(899);
      expect(response.body.expires_in).toBeLessThanOrEqual(900);
      expect(typeof response.body.access_token).toBe('string');
      expect(typeof response.body.refresh_token).toBe('string');
      expect(response.body.access_token).not.toBe(code);

      const accessHash = sha256Hex(response.body.access_token);
      const refreshHash = sha256Hex(response.body.refresh_token);
      expect(context.repository.accessTokens.has(accessHash)).toBe(true);
      expect(context.repository.accessTokens.has(response.body.access_token)).toBe(false);
      expect(context.repository.refreshTokens.has(refreshHash)).toBe(true);
      expect(context.repository.refreshTokens.has(response.body.refresh_token)).toBe(false);
      const access = context.repository.accessTokens.get(accessHash);
      expect(access).toMatchObject({
        clientId: CIMD_CLIENT_ID,
        userId: ACCOUNT.userId,
        tenantId: ACCOUNT.tenantId,
        resource: RESOURCE,
        scopes: ['memories:read', 'memories:write'],
      });
      const refresh = context.repository.refreshTokens.get(refreshHash);
      expect(Date.parse(access?.expiresAt ?? '') - Date.now()).toBeGreaterThan(15 * 60 * 1000 - 5_000);
      expect(Date.parse(refresh?.expiresAt ?? '') - Date.now()).toBeGreaterThan(30 * 24 * 60 * 60 * 1000 - 5_000);
      expect(context.repository.codes.has(sha256Hex(code))).toBe(false);

      await exchangeCode(context, { code, verifier }, 400).expect((res) =>
        expect(res.body.error).toBe('invalid_grant'),
      );
      expect(context.repository.accessTokens.size).toBe(1);
    });

    it('rejects a wrong PKCE verifier and consumes the code', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      await exchangeCode(context, { code, verifier: `${verifier}x` }, 400).expect((res) =>
        expect(res.body.error).toBe('invalid_grant'),
      );
      await exchangeCode(context, { code, verifier }, 400).expect((res) =>
        expect(res.body.error).toBe('invalid_grant'),
      );
    });

    it('rejects an expired authorization code', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      const codeHash = sha256Hex(code);
      const record = context.repository.codes.get(codeHash);
      if (!record) throw new Error('Missing code record');
      record.expiresAt = new Date(Date.now() - 1_000).toISOString();
      await exchangeCode(context, { code, verifier }, 400).expect((res) =>
        expect(res.body.error).toBe('invalid_grant'),
      );
    });

    it('rejects requests with a missing or mismatched resource and unsupported grants', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
          client_id: CIMD_CLIENT_ID,
        })
        .expect(400)
        .expect((res) => expect(res.body.error).toBe('invalid_target'));
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
          client_id: CIMD_CLIENT_ID,
          resource: 'https://other.example',
        })
        .expect(400)
        .expect((res) => expect(res.body.error).toBe('invalid_target'));
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({ grant_type: 'password', username: 'a', password: 'b', client_id: CIMD_CLIENT_ID })
        .expect(400)
        .expect((res) => expect(res.body.error).toBe('unsupported_grant_type'));
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
          client_secret: 'not-allowed',
        })
        .expect(400)
        .expect((res) => expect(res.body.error).toBe('invalid_client'));
    });

    it('creates a grant only when the authorization code is exchanged', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      expect(context.repository.grants.size).toBe(0);
      expect(context.repository.activeGrants.size).toBe(0);
      const storedCode = context.repository.codes.get(sha256Hex(code));
      expect(storedCode).toMatchObject({ clientName: 'Example AI' });
      expect(storedCode?.grantId).toBeUndefined();

      const tokens = await exchangeCode(context, { code, verifier }).expect(200);

      expect(context.repository.grants.size).toBe(1);
      expect(context.repository.activeGrants.size).toBe(1);
      const grant = [...context.repository.grants.values()][0];
      expect(grant).toMatchObject({ status: 'active', scopes: ['memories:read', 'memories:write'] });
      expect(grant?.lastUsedAt).toBeTruthy();
      expect(context.repository.accessTokens.get(sha256Hex(tokens.body.access_token as string))?.grantId).toBe(
        grant?.grantId,
      );
      expect(context.repository.refreshTokens.get(sha256Hex(tokens.body.refresh_token as string))?.grantId).toBe(
        grant?.grantId,
      );
    });

    it('leaves no grant when an exchange fails', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      await exchangeCode(context, { code, verifier: `${verifier}x` }, 400).expect((response) =>
        expect(response.body.error).toBe('invalid_grant'),
      );
      expect(context.repository.grants.size).toBe(0);
      expect(context.repository.activeGrants.size).toBe(0);
      expect(context.repository.accessTokens.size).toBe(0);
      expect(context.repository.refreshTokens.size).toBe(0);
    });

    it('applies new scopes to an existing grant only after exchange', async () => {
      const first = await approveAndGetCode(context, { scope: 'memories:read' });
      const firstTokens = await exchangeCode(context, { code: first.code, verifier: first.verifier });
      const existing = [...context.repository.grants.values()][0];
      expect(existing?.scopes).toEqual(['memories:read']);

      const { code, verifier } = await approveAndGetCode(context, { scope: 'memories:read memories:write' });
      expect(context.repository.codes.get(sha256Hex(code))?.grantId).toBe(existing?.grantId);
      expect([...context.repository.grants.values()][0]?.scopes).toEqual(['memories:read']);
      expect(context.repository.grants.size).toBe(1);

      const secondTokens = await exchangeCode(context, { code, verifier });
      expect(context.repository.grants.size).toBe(1);
      expect([...context.repository.grants.values()][0]).toMatchObject({
        grantId: existing?.grantId,
        scopes: ['memories:read', 'memories:write'],
      });
      expect(context.repository.accessTokens.get(sha256Hex(firstTokens.body.access_token))?.grantId).toBe(
        existing?.grantId,
      );
      expect(context.repository.accessTokens.get(sha256Hex(secondTokens.body.access_token))?.grantId).toBe(
        existing?.grantId,
      );
    });

    it('rejects a code bound to a revoked grant', async () => {
      const first = await approveAndGetCode(context);
      await exchangeCode(context, { code: first.code, verifier: first.verifier });
      const grant = [...context.repository.grants.values()][0];
      if (!grant) throw new Error('Missing grant');

      const { code, verifier } = await approveAndGetCode(context);
      expect(context.repository.codes.get(sha256Hex(code))?.grantId).toBe(grant.grantId);
      await expect(
        context.repository.revokeGrant(ACCOUNT.userId, grant.grantId, new Date().toISOString()),
      ).resolves.toBe(true);

      await exchangeCode(context, { code, verifier }, 400).expect((response) =>
        expect(response.body.error).toBe('invalid_grant'),
      );
      expect(context.repository.grants.size).toBe(1);
      expect(context.repository.grants.get(`${ACCOUNT.userId}:${grant.grantId}`)?.status).toBe('revoked');
      expect(context.repository.accessTokens.size).toBe(1);
      expect(context.repository.refreshTokens.size).toBe(1);
    });

    it('creates one active grant for concurrent exchanges of different codes', async () => {
      const readCode = await approveAndGetCode(context, { scope: 'memories:read' });
      const writeCode = await approveAndGetCode(context, { scope: 'memories:write' });
      expect(context.repository.grants.size).toBe(0);

      const responses = await Promise.all([
        exchangeCode(context, { code: readCode.code, verifier: readCode.verifier }),
        exchangeCode(context, { code: writeCode.code, verifier: writeCode.verifier }),
      ]);
      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      expect(context.repository.grants.size).toBe(1);
      expect(context.repository.activeGrants.size).toBe(1);
      const grant = [...context.repository.grants.values()][0];
      expect(grant).toMatchObject({
        status: 'active',
        scopes: ['memories:read', 'memories:write'],
      });
      for (const response of responses) {
        expect(context.repository.accessTokens.get(sha256Hex(response.body.access_token as string))?.grantId).toBe(
          grant?.grantId,
        );
        expect(context.repository.refreshTokens.get(sha256Hex(response.body.refresh_token as string))?.grantId).toBe(
          grant?.grantId,
        );
      }
      expect(context.repository.accessTokens.size).toBe(2);
      expect(context.repository.refreshTokens.size).toBe(2);
    });

    it('allows only one concurrent exchange of the same code', async () => {
      const { code, verifier } = await approveAndGetCode(context);
      const responses = await Promise.all([
        request(context.http).post('/oauth/token').type('form').send({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        }),
        request(context.http).post('/oauth/token').type('form').send({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
      expect(context.repository.accessTokens.size).toBe(1);
    });
  });

  describe('refresh tokens', () => {
    async function getTokens() {
      const { code, verifier } = await approveAndGetCode(context);
      const response = await exchangeCode(context, { code, verifier });
      return {
        accessToken: response.body.access_token as string,
        refreshToken: response.body.refresh_token as string,
      };
    }

    it('rotates refresh tokens and narrows requested scopes', async () => {
      const tokens = await getTokens();
      const rotated = await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
          scope: 'memories:read',
        })
        .expect(200);
      expect(rotated.body.access_token).not.toBe(tokens.accessToken);
      expect(rotated.body.refresh_token).not.toBe(tokens.refreshToken);
      expect(rotated.body.scope).toBe('memories:read');
      expect(rotated.body.expires_in).toBeGreaterThanOrEqual(899);
      expect(rotated.body.expires_in).toBeLessThanOrEqual(900);
      expect(context.repository.refreshTokens.get(sha256Hex(tokens.refreshToken))?.status).toBe('rotated');
      expect(context.repository.refreshTokens.get(sha256Hex(rotated.body.refresh_token))?.status).toBe('active');
      expect(context.repository.accessTokens.get(sha256Hex(rotated.body.access_token))?.scopes).toEqual([
        'memories:read',
      ]);
    });

    it('revokes the grant when a rotated refresh token is reused', async () => {
      const tokens = await getTokens();
      const rotated = await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        })
        .expect(200);
      const nextRefreshToken = rotated.body.refresh_token as string;
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_grant'));
      const grant = [...context.repository.grants.values()][0];
      expect(grant?.status).toBe('revoked');
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: nextRefreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_grant'));
    });

    it('rejects expired refresh tokens and mismatched resources', async () => {
      const tokens = await getTokens();
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: 'https://other.example',
        })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_target'));
      const record = context.repository.refreshTokens.get(sha256Hex(tokens.refreshToken));
      if (!record) throw new Error('Missing refresh record');
      record.expiresAt = new Date(Date.now() - 1_000).toISOString();
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_grant'));
    });
  });

  describe('token revocation', () => {
    async function getTokens() {
      const { code, verifier } = await approveAndGetCode(context);
      const response = await exchangeCode(context, { code, verifier });
      return {
        accessToken: response.body.access_token as string,
        refreshToken: response.body.refresh_token as string,
      };
    }

    it('revokes an access token only for its owning client', async () => {
      const tokens = await getTokens();
      const other = await request(context.http)
        .post('/oauth/register')
        .set('x-forwarded-for', '198.51.100.30')
        .send({ client_name: 'Other Client', redirect_uris: ['https://other.example/callback'] })
        .expect(201);
      await request(context.http)
        .post('/oauth/revoke')
        .type('form')
        .send({ token: tokens.accessToken, client_id: other.body.client_id })
        .expect(200);
      expect(context.repository.accessTokens.has(sha256Hex(tokens.accessToken))).toBe(true);

      const response = await request(context.http)
        .post('/oauth/revoke')
        .type('form')
        .send({ token: tokens.accessToken, client_id: CIMD_CLIENT_ID })
        .expect(200);
      expect(response.text).toBe('');
      expect(context.repository.accessTokens.has(sha256Hex(tokens.accessToken))).toBe(false);
      expect(context.repository.refreshTokens.get(sha256Hex(tokens.refreshToken))?.status).toBe('active');

      await request(context.http)
        .post('/oauth/revoke')
        .type('form')
        .send({ token: 'unknown-token', client_id: CIMD_CLIENT_ID })
        .expect(200);
    });

    it('revokes the grant when a refresh token is revoked', async () => {
      const tokens = await getTokens();
      await request(context.http)
        .post('/oauth/revoke')
        .type('form')
        .send({ token: tokens.refreshToken, client_id: CIMD_CLIENT_ID })
        .expect(200);
      expect([...context.repository.grants.values()][0]?.status).toBe('revoked');
      await request(context.http)
        .post('/oauth/token')
        .type('form')
        .send({
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
          client_id: CIMD_CLIENT_ID,
          resource: RESOURCE,
        })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_grant'));
    });

    it('requires a known client and form encoding', async () => {
      const tokens = await getTokens();
      await request(context.http)
        .post('/oauth/revoke')
        .type('form')
        .send({ token: tokens.accessToken })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_request'));
      await request(context.http)
        .post('/oauth/revoke')
        .type('form')
        .send({ token: tokens.accessToken, client_id: 'unknown' })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_client'));
      await request(context.http)
        .post('/oauth/revoke')
        .send({ token: tokens.accessToken, client_id: CIMD_CLIENT_ID })
        .expect(400)
        .expect((response) => expect(response.body.error).toBe('invalid_request'));
    });
  });
});

describe('OAuth authorization service', () => {
  it('reports a missing pending request as invalid', async () => {
    process.env = {
      ...previousEnvironment,
      OAUTH_ISSUER_URL: ISSUER,
      OAUTH_MCP_RESOURCE_URL: RESOURCE,
      OAUTH_CONSENT_URL: CONSENT,
      OAUTH_DATA_TABLE_NAME: 'test-oauth-data',
    };
    const context = await boot();
    try {
      await expect(context.authorization.approvePendingRequest('missing-request', ACCOUNT)).rejects.toBeInstanceOf(
        OAuthProblem,
      );
    } finally {
      await context.app.close();
      process.env = previousEnvironment;
    }
  });
});
