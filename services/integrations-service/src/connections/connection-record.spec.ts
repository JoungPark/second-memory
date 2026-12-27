import {
  connectionKey,
  decodeConnectionItem,
  decodeGoogleLinkItem,
  decodeOAuthStateItem,
  encodeConnectionItem,
  encodeGoogleLinkItem,
  encodeOAuthStateItem,
  googleLinkKey,
  oauthStateKey,
  toInstant,
  type ConnectionRecord,
  type GoogleLinkRecord,
  type OAuthStateRecord,
} from './connection-record';

const userId = '00000000-0000-4000-8000-000000000001';
const tenantId = '00000000-0000-4000-8000-000000000002';
const connectionId = '00000000-0000-4000-8000-000000000003';
const providerAccountId = '123456789012345678901';

const connection: ConnectionRecord = {
  connectionId,
  userId,
  provider: 'google',
  providerAccountId,
  email: 'alice@example.com',
  scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'],
  refreshTokenCiphertext: 'Y2lwaGVydGV4dA==',
  refreshTokenKeyId: 'arn:aws:kms:ap-southeast-2:123456789012:key/test',
  status: 'active',
  linkedAt: '2026-12-24T01:02:03.123456Z',
  updatedAt: '2026-12-24T04:05:06.654321Z',
};

const link: GoogleLinkRecord = {
  userId,
  providerAccountId,
  connectionId,
};

const state: OAuthStateRecord = {
  state: 'oauth-state_1234567890',
  userId,
  tenantId,
  kind: 'link',
  integration: 'gmail',
  requestedScopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'],
  codeVerifier: 'verifier_1234567890-._~',
  expiresAt: '2026-12-24T01:12:03.000000Z',
};

describe('connection record encoding', () => {
  it('round-trips a connection record', () => {
    const item = encodeConnectionItem(connection);
    expect(item).toMatchObject({
      pk: { S: `USER#${userId}` },
      sk: { S: `CONNECTION#${connectionId}` },
      provider: { S: 'google' },
      providerAccountId: { S: providerAccountId },
      email: { S: 'alice@example.com' },
      scopes: { L: connection.scopes.map((scope) => ({ S: scope })) },
      status: { S: 'active' },
    });
    expect(decodeConnectionItem(item)).toEqual(connection);
  });

  it('rejects malformed connection items', () => {
    const item = encodeConnectionItem(connection);
    const invalid: Array<Record<string, unknown>> = [
      { ...item, pk: { S: 'USER#not-a-uuid' } },
      { ...item, sk: { S: `GOOGLE#${providerAccountId}` } },
      { ...item, provider: { S: 'slack' } },
      { ...item, providerAccountId: { S: 'has space' } },
      { ...item, email: { S: '' } },
      { ...item, scopes: { S: 'openid' } },
      { ...item, refreshTokenCiphertext: { S: '' } },
      { ...item, refreshTokenKeyId: { S: '' } },
      { ...item, status: { S: 'expired' } },
      { ...item, linkedAt: { S: '2026-12-24T01:02:03Z' } },
      { ...item, linkedAt: { S: '2026-02-30T01:02:03.000000Z' } },
      { ...item, updatedAt: undefined },
    ];
    for (const malformed of invalid) {
      expect(() => decodeConnectionItem(malformed as Record<string, never>)).toThrow(
        'Invalid DynamoDB integration item',
      );
    }
  });

  it('rejects invalid connection records while encoding', () => {
    expect(() => encodeConnectionItem({ ...connection, connectionId: 'not-a-uuid' })).toThrow(
      'Invalid DynamoDB integration item',
    );
    expect(() => encodeConnectionItem({ ...connection, status: 'expired' as never })).toThrow(
      'Invalid DynamoDB integration item',
    );
    expect(() => connectionKey(userId, 'not-a-uuid')).toThrow('Invalid DynamoDB integration item');
  });

  it('round-trips a user-scoped Google link item', () => {
    const item = encodeGoogleLinkItem(link);
    expect(item).toEqual({
      pk: { S: `USER#${userId}` },
      sk: { S: `GOOGLE#${providerAccountId}` },
      connectionId: { S: connectionId },
    });
    expect(decodeGoogleLinkItem(item)).toEqual(link);
    expect(() => decodeGoogleLinkItem({ ...item, connectionId: { S: 'bad' } })).toThrow(
      'Invalid DynamoDB integration item',
    );
    expect(() => decodeGoogleLinkItem({ ...item, sk: { S: 'CONNECTION#something' } })).toThrow(
      'Invalid DynamoDB integration item',
    );
    expect(() => googleLinkKey(userId, 'bad account')).toThrow('Invalid DynamoDB integration item');
  });

  it('round-trips OAuth state with a TTL, requested scopes, integration, and optional reconnect connection', () => {
    const item = encodeOAuthStateItem({ ...state, kind: 'reconnect', connectionId });
    expect(item).toMatchObject({
      pk: { S: `STATE#${state.state}` },
      sk: { S: 'STATE' },
      kind: { S: 'reconnect' },
      integration: { S: 'gmail' },
      requestedScopes: { L: state.requestedScopes.map((scope) => ({ S: scope })) },
      connectionId: { S: connectionId },
      ttl: { N: String(Math.ceil(Date.parse('2026-12-24T01:12:03.000Z') / 1000)) },
    });
    expect(decodeOAuthStateItem(item)).toEqual({ ...state, kind: 'reconnect', connectionId });

    const calendarState: OAuthStateRecord = {
      ...state,
      integration: 'calendar',
      requestedScopes: [
        'openid',
        'email',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events.owned.readonly',
      ],
    };
    expect(decodeOAuthStateItem(encodeOAuthStateItem(calendarState))).toEqual(calendarState);
    expect(oauthStateKey(state.state)).toEqual({ pk: { S: `STATE#${state.state}` }, sk: { S: 'STATE' } });
  });

  it('rejects malformed OAuth state items', () => {
    const item = encodeOAuthStateItem(state);
    const invalid: Array<Record<string, unknown>> = [
      { ...item, pk: { S: 'STATE#bad state' } },
      { ...item, sk: { S: 'OTHER' } },
      { ...item, kind: { S: 'refresh' } },
      { ...item, integration: { S: 'slack' } },
      { ...item, requestedScopes: { S: 'openid' } },
      { ...item, requestedScopes: { L: [] } },
      { ...item, requestedScopes: { L: [{ S: '' }] } },
      { ...item, connectionId: { S: 'bad' } },
      { ...item, codeVerifier: { S: '' } },
      { ...item, expiresAt: { S: 'tomorrow' } },
      { ...item, userId: { S: 'bad' } },
    ];
    for (const malformed of invalid) {
      expect(() => decodeOAuthStateItem(malformed as Record<string, never>)).toThrow(
        'Invalid DynamoDB integration item',
      );
    }
  });

  it('rejects OAuth state records with invalid integration or requested scopes while encoding', () => {
    expect(() => encodeOAuthStateItem({ ...state, integration: 'slack' as never })).toThrow(
      'Invalid DynamoDB integration item',
    );
    expect(() => encodeOAuthStateItem({ ...state, requestedScopes: [] })).toThrow('Invalid DynamoDB integration item');
    expect(() => encodeOAuthStateItem({ ...state, requestedScopes: [''] })).toThrow(
      'Invalid DynamoDB integration item',
    );
  });

  it('formats instants with microseconds', () => {
    expect(toInstant(new Date('2026-12-24T01:02:03.123Z'))).toBe('2026-12-24T01:02:03.123000Z');
  });
});
