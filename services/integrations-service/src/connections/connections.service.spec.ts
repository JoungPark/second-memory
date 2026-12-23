import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RequestContext } from '@second-memory/shared-types';
import { Logger } from '@nestjs/common';
import { type ConnectionRecord, type OAuthStateRecord } from './connection-record';
import { ConnectionLinkConflictError, DynamoConnectionsStore } from './dynamo-connections-store';
import { DynamoStateStore } from './dynamo-state-store';
import { ConnectionsService } from './connections.service';
import { GMAIL_READONLY_SCOPE, type GoogleOAuthClient } from './google-oauth.client';
import type { TokenCipher } from './token-cipher';

const alice: RequestContext = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};
const bob: RequestContext = {
  userId: '00000000-0000-4000-8000-000000000003',
  tenantId: '00000000-0000-4000-8000-000000000004',
};
const existingConnectionId = '00000000-0000-4000-8000-000000000011';

class MemoryConnectionsStore {
  readonly records = new Map<string, ConnectionRecord>();
  private key(userId: string, connectionId: string) {
    return `${userId}:${connectionId}`;
  }
  async findById(userId: string, connectionId: string) {
    return this.records.get(this.key(userId, connectionId));
  }
  async findByGoogleAccount(userId: string, providerAccountId: string) {
    return [...this.records.values()].find(
      (record) => record.userId === userId && record.providerAccountId === providerAccountId,
    );
  }
  async listByUser(userId: string) {
    return [...this.records.values()].filter((record) => record.userId === userId);
  }
  async saveConnection(record: ConnectionRecord) {
    const existing = await this.findByGoogleAccount(record.userId, record.providerAccountId);
    if (existing && existing.connectionId !== record.connectionId) {
      throw new ConnectionLinkConflictError(existing.connectionId);
    }
    const next = existing ? { ...record, linkedAt: existing.linkedAt } : record;
    this.records.set(this.key(next.userId, next.connectionId), next);
    return { connection: next, created: !existing };
  }
  async deleteConnection(userId: string, connectionId: string) {
    return this.records.delete(this.key(userId, connectionId));
  }
}

class MemoryStateStore {
  readonly states = new Map<string, OAuthStateRecord>();
  async createState(record: OAuthStateRecord) {
    if (this.states.has(record.state)) throw new Error('duplicate');
    this.states.set(record.state, record);
  }
  async consumeState(state: string, now = new Date()) {
    const record = this.states.get(state);
    this.states.delete(state);
    if (!record) return undefined;
    if (new Date(`${record.expiresAt.slice(0, 23)}Z`).getTime() <= now.getTime()) return undefined;
    return record;
  }
}

function fixture() {
  const connections = new MemoryConnectionsStore();
  const states = new MemoryStateStore();
  const oauth = {
    buildAuthorizationUrl: jest.fn(
      ({ state, codeChallenge }: { state: string; codeChallenge: string }) =>
        `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&code_challenge=${codeChallenge}`,
    ),
    exchangeCode: jest.fn(),
    getUserInfo: jest.fn(),
    revokeToken: jest.fn(),
  };
  const cipher = {
    encrypt: jest.fn(async (token: string, context: { connectionId: string }) => ({
      ciphertext: Buffer.from(token).toString('base64'),
      keyId: `key:${context.connectionId}`,
    })),
    decrypt: jest.fn(async (encrypted: { ciphertext: string; keyId: string }, context: { connectionId: string }) => {
      if (encrypted.keyId !== `key:${context.connectionId}`) throw new Error('context mismatch');
      return Buffer.from(encrypted.ciphertext, 'base64').toString();
    }),
  };
  const service = new ConnectionsService(
    new ConfigService({ web: { connectionsReturnUrl: 'https://localhost:3000' } }),
    connections as unknown as DynamoConnectionsStore,
    states as unknown as DynamoStateStore,
    oauth as unknown as GoogleOAuthClient,
    cipher as unknown as TokenCipher,
  );
  return { service, connections, states, oauth, cipher };
}

const grant = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  scopes: ['openid', 'email', GMAIL_READONLY_SCOPE],
};
const userInfo = { providerAccountId: '123456789012345678901', email: 'alice@example.com' };

async function startFlow(
  service: ConnectionsService,
  states: MemoryStateStore,
  context: RequestContext,
  request: { connectionId?: string } = {},
) {
  const response = await service.start(context, request);
  const url = new URL(response.authorizationUrl);
  const state = url.searchParams.get('state')!;
  const record = states.states.get(state)!;
  return { url, state, record };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('ConnectionsService', () => {
  it('creates single-use PKCE state for linking and reconnect', async () => {
    const { service, connections, states, oauth } = fixture();
    const before = Date.now();
    const first = await startFlow(service, states, alice);
    expect(first.record).toMatchObject({
      userId: alice.userId,
      tenantId: alice.tenantId,
      kind: 'link',
    });
    expect(first.record.connectionId).toBeUndefined();
    expect(first.record.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(first.record.expiresAt).getTime()).toBeGreaterThanOrEqual(before + 10 * 60 * 1000 - 1000);
    expect(first.url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.url.searchParams.get('code_challenge')).not.toBe(first.record.codeVerifier);

    const existing: ConnectionRecord = {
      connectionId: existingConnectionId,
      userId: alice.userId,
      provider: 'google',
      providerAccountId: userInfo.providerAccountId,
      email: userInfo.email,
      scopes: grant.scopes,
      refreshTokenCiphertext: 'YQ==',
      refreshTokenKeyId: `key:${existingConnectionId}`,
      status: 'needs_reauth',
      linkedAt: '2026-12-01T00:00:00.000000Z',
      updatedAt: '2026-12-01T00:00:00.000000Z',
    };
    await connections.saveConnection(existing);
    const reconnect = await startFlow(service, states, alice, { connectionId: existingConnectionId });
    expect(reconnect.record).toMatchObject({ kind: 'reconnect', connectionId: existingConnectionId });
    expect(oauth.buildAuthorizationUrl).toHaveBeenCalledTimes(2);

    await expect(startFlow(service, states, bob, { connectionId: existingConnectionId })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('redirects callback failures to the configured web URL without throwing', async () => {
    const { service, states, oauth, cipher, connections } = fixture();
    await expect(service.handleCallback({ state: 'unknown', code: 'code' })).resolves.toEqual({
      result: 'invalid_state',
      redirectUrl: 'https://localhost:3000/?screen=integrations&gmail=invalid_state',
    });
    expect(oauth.exchangeCode).not.toHaveBeenCalled();

    const denied = await startFlow(service, states, alice);
    await expect(service.handleCallback({ state: denied.state, error: 'access_denied' })).resolves.toMatchObject({
      result: 'denied',
    });
    await expect(service.handleCallback({ state: denied.state, error: 'access_denied' })).resolves.toMatchObject({
      result: 'invalid_state',
    });

    const googleError = await startFlow(service, states, alice);
    await expect(service.handleCallback({ state: googleError.state, error: 'server_error' })).resolves.toMatchObject({
      result: 'error',
    });

    const missingCode = await startFlow(service, states, alice);
    await expect(service.handleCallback({ state: missingCode.state })).resolves.toMatchObject({ result: 'error' });

    const throwing = await startFlow(service, states, alice);
    oauth.exchangeCode.mockRejectedValueOnce(new Error('network down'));
    await expect(service.handleCallback({ state: throwing.state, code: 'code' })).resolves.toMatchObject({
      result: 'error',
    });
    expect(cipher.encrypt).not.toHaveBeenCalled();
    expect(connections.records.size).toBe(0);
  });

  it('requires the Gmail readonly scope and a refresh token at callback', async () => {
    const { service, states, oauth, cipher, connections } = fixture();

    const missingScope = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce({ ...grant, scopes: ['openid', 'email'] });
    await expect(service.handleCallback({ state: missingScope.state, code: 'code' })).resolves.toMatchObject({
      result: 'missing_scope',
    });
    expect(oauth.getUserInfo).not.toHaveBeenCalled();

    const missingRefresh = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce({ accessToken: 'access-token', scopes: grant.scopes });
    await expect(service.handleCallback({ state: missingRefresh.state, code: 'code' })).resolves.toMatchObject({
      result: 'missing_refresh_token',
    });
    expect(oauth.getUserInfo).not.toHaveBeenCalled();

    expect(cipher.encrypt).not.toHaveBeenCalled();
    expect(connections.records.size).toBe(0);
  });

  it('links an account, encrypts the token with the connection context, and lists summaries without secrets', async () => {
    const { service, states, oauth, cipher, connections } = fixture();
    const flow = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce(grant);
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    const outcome = await service.handleCallback({ state: flow.state, code: 'code' });
    expect(outcome).toMatchObject({ result: 'connected' });
    expect(oauth.exchangeCode).toHaveBeenCalledWith('code', flow.record.codeVerifier);

    const saved = [...connections.records.values()][0];
    expect(saved).toMatchObject({
      userId: alice.userId,
      provider: 'google',
      providerAccountId: userInfo.providerAccountId,
      email: userInfo.email,
      scopes: grant.scopes,
      status: 'active',
      refreshTokenCiphertext: Buffer.from('refresh-token').toString('base64'),
      refreshTokenKeyId: `key:${saved.connectionId}`,
    });
    expect(cipher.encrypt).toHaveBeenCalledWith('refresh-token', {
      userId: alice.userId,
      provider: 'google',
      providerAccountId: userInfo.providerAccountId,
      connectionId: saved.connectionId,
    });

    await expect(service.list(alice)).resolves.toEqual({
      connections: [
        {
          id: saved.connectionId,
          provider: 'google',
          email: userInfo.email,
          scopes: grant.scopes,
          status: 'active',
          linkedAt: saved.linkedAt,
          updatedAt: saved.updatedAt,
        },
      ],
    });
    await expect(service.list(bob)).resolves.toEqual({ connections: [] });
  });

  it('reuses the same connection for a same-user duplicate link and preserves linkedAt', async () => {
    const { service, states, oauth, cipher, connections } = fixture();
    const first = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce(grant);
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    await service.handleCallback({ state: first.state, code: 'code' });
    const original = [...connections.records.values()][0];

    const second = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce({ ...grant, refreshToken: 'new-refresh-token' });
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    const outcome = await service.handleCallback({ state: second.state, code: 'code' });
    expect(outcome).toMatchObject({ result: 'reconnected' });
    expect(connections.records.size).toBe(1);
    const updated = [...connections.records.values()][0];
    expect(updated.connectionId).toBe(original.connectionId);
    expect(updated.linkedAt).toBe(original.linkedAt);
    expect(updated.refreshTokenCiphertext).toBe(Buffer.from('new-refresh-token').toString('base64'));
    expect(updated.refreshTokenKeyId).toBe(`key:${original.connectionId}`);
    expect(cipher.encrypt).toHaveBeenLastCalledWith('new-refresh-token', {
      userId: alice.userId,
      provider: 'google',
      providerAccountId: userInfo.providerAccountId,
      connectionId: original.connectionId,
    });
  });

  it('allows two users to link the same Google account with independent connections', async () => {
    const { service, states, oauth, connections } = fixture();
    for (const context of [alice, bob]) {
      const flow = await startFlow(service, states, context);
      oauth.exchangeCode.mockResolvedValueOnce(grant);
      oauth.getUserInfo.mockResolvedValueOnce(userInfo);
      await expect(service.handleCallback({ state: flow.state, code: 'code' })).resolves.toMatchObject({
        result: 'connected',
      });
    }
    expect(connections.records.size).toBe(2);
    const aliceConnection = (await service.list(alice)).connections[0];
    const bobConnection = (await service.list(bob)).connections[0];
    expect(aliceConnection.id).not.toBe(bobConnection.id);
    await service.remove(alice, aliceConnection.id);
    await expect(service.list(bob)).resolves.toMatchObject({ connections: [{ id: bobConnection.id }] });
  });

  it('updates the same connection on reconnect only for the selected Google account', async () => {
    const { service, states, oauth, connections } = fixture();
    const first = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce(grant);
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    await service.handleCallback({ state: first.state, code: 'code' });
    const original = [...connections.records.values()][0];

    const wrongAccount = await startFlow(service, states, alice, { connectionId: original.connectionId });
    oauth.exchangeCode.mockResolvedValueOnce(grant);
    oauth.getUserInfo.mockResolvedValueOnce({ providerAccountId: '999', email: 'other@example.com' });
    await expect(service.handleCallback({ state: wrongAccount.state, code: 'code' })).resolves.toMatchObject({
      result: 'error',
    });
    expect([...connections.records.values()][0].refreshTokenCiphertext).toBe(original.refreshTokenCiphertext);

    const reconnect = await startFlow(service, states, alice, { connectionId: original.connectionId });
    oauth.exchangeCode.mockResolvedValueOnce({ ...grant, refreshToken: 'reconnected-token' });
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    await expect(service.handleCallback({ state: reconnect.state, code: 'code' })).resolves.toMatchObject({
      result: 'reconnected',
    });
    expect(connections.records.size).toBe(1);
    expect([...connections.records.values()][0]).toMatchObject({
      connectionId: original.connectionId,
      linkedAt: original.linkedAt,
      status: 'active',
      refreshTokenCiphertext: Buffer.from('reconnected-token').toString('base64'),
    });
  });

  it('decrypts and revokes on disconnect, and still deletes when Google revocation fails', async () => {
    const { service, states, oauth, cipher, connections } = fixture();
    const flow = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce(grant);
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    oauth.revokeToken.mockResolvedValueOnce(undefined);
    await service.handleCallback({ state: flow.state, code: 'code' });
    const saved = [...connections.records.values()][0];

    await service.remove(alice, saved.connectionId);
    expect(cipher.decrypt).toHaveBeenCalledWith(
      { ciphertext: saved.refreshTokenCiphertext, keyId: saved.refreshTokenKeyId },
      {
        userId: alice.userId,
        provider: 'google',
        providerAccountId: userInfo.providerAccountId,
        connectionId: saved.connectionId,
      },
    );
    expect(oauth.revokeToken).toHaveBeenCalledWith('refresh-token');
    expect(connections.records.size).toBe(0);

    const second = await startFlow(service, states, alice);
    oauth.exchangeCode.mockResolvedValueOnce(grant);
    oauth.getUserInfo.mockResolvedValueOnce(userInfo);
    await service.handleCallback({ state: second.state, code: 'code' });
    const again = [...connections.records.values()][0];
    oauth.revokeToken.mockRejectedValueOnce(new Error('Google down'));
    await expect(service.remove(alice, again.connectionId)).resolves.toBeUndefined();
    expect(connections.records.size).toBe(0);
    await expect(service.remove(alice, again.connectionId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(bob, existingConnectionId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('validates the configured web return URL', () => {
    for (const invalid of ['not-a-url', 'https://user:pass@localhost:3000', 'https://localhost:3000?a=1']) {
      expect(
        () =>
          new ConnectionsService(
            new ConfigService({ web: { connectionsReturnUrl: invalid } }),
            {} as DynamoConnectionsStore,
            {} as DynamoStateStore,
            {} as GoogleOAuthClient,
            {} as TokenCipher,
          ),
      ).toThrow('WEB_CONNECTIONS_RETURN_URL');
    }
  });
});
