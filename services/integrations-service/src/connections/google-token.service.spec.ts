import { Logger } from '@nestjs/common';
import type { ConnectionRecord } from './connection-record';
import { DynamoConnectionsStore } from './dynamo-connections-store';
import { GoogleOAuthClient, GoogleOAuthError } from './google-oauth.client';
import { ConnectionNeedsReauthError, GoogleTokenService } from './google-token.service';
import { TokenCipher } from './token-cipher';

const connection: ConnectionRecord = {
  connectionId: '00000000-0000-4000-8000-000000000003',
  userId: '00000000-0000-4000-8000-000000000001',
  provider: 'google',
  providerAccountId: '123456789012345678901',
  email: 'alice@example.com',
  scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'],
  refreshTokenCiphertext: 'b2xkLXRva2Vu',
  refreshTokenKeyId: 'key-arn',
  status: 'active',
  linkedAt: '2026-12-01T00:00:00.000000Z',
  updatedAt: '2026-12-01T00:00:00.000000Z',
};

const context = {
  userId: connection.userId,
  provider: 'google',
  providerAccountId: connection.providerAccountId,
  connectionId: connection.connectionId,
};

function fixture() {
  const connections = { saveConnection: jest.fn().mockResolvedValue({ connection, created: false }) };
  const cipher = {
    decrypt: jest.fn().mockResolvedValue('refresh-token'),
    encrypt: jest.fn().mockResolvedValue({ ciphertext: 'bmV3', keyId: 'new-key-arn' }),
  };
  const oauth = { refreshAccessToken: jest.fn() };
  const service = new GoogleTokenService(
    connections as unknown as DynamoConnectionsStore,
    cipher as unknown as TokenCipher,
    oauth as unknown as GoogleOAuthClient,
  );
  return { service, connections, cipher, oauth };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('GoogleTokenService', () => {
  it('decrypts the stored refresh token and returns a fresh access token', async () => {
    const { service, connections, cipher, oauth } = fixture();
    oauth.refreshAccessToken.mockResolvedValueOnce({ accessToken: 'access-token' });

    await expect(service.getAccessToken(connection)).resolves.toBe('access-token');
    expect(cipher.decrypt).toHaveBeenCalledWith(
      { ciphertext: connection.refreshTokenCiphertext, keyId: connection.refreshTokenKeyId },
      context,
    );
    expect(oauth.refreshAccessToken).toHaveBeenCalledWith('refresh-token');
    expect(cipher.encrypt).not.toHaveBeenCalled();
    expect(connections.saveConnection).not.toHaveBeenCalled();
  });

  it('re-encrypts and persists a rotated refresh token with the same connection context', async () => {
    const { service, connections, cipher, oauth } = fixture();
    oauth.refreshAccessToken.mockResolvedValueOnce({
      accessToken: 'access-token',
      refreshToken: 'rotated-refresh-token',
    });

    await expect(service.getAccessToken(connection)).resolves.toBe('access-token');
    expect(cipher.encrypt).toHaveBeenCalledWith('rotated-refresh-token', context);
    expect(connections.saveConnection).toHaveBeenCalledWith({
      ...connection,
      refreshTokenCiphertext: 'bmV3',
      refreshTokenKeyId: 'new-key-arn',
      updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/),
    });
    const saved = connections.saveConnection.mock.calls[0][0] as ConnectionRecord;
    expect(saved.connectionId).toBe(connection.connectionId);
    expect(saved.linkedAt).toBe(connection.linkedAt);
    expect(saved.updatedAt).not.toBe(connection.updatedAt);
    expect(saved.status).toBe('active');
  });

  it('marks the connection needs_reauth and throws a typed error on invalid_grant', async () => {
    const { service, connections, cipher, oauth } = fixture();
    oauth.refreshAccessToken.mockRejectedValueOnce(
      new GoogleOAuthError('Google refresh token is invalid', 'invalid_grant'),
    );

    await expect(service.getAccessToken(connection)).rejects.toBeInstanceOf(ConnectionNeedsReauthError);
    expect(cipher.encrypt).not.toHaveBeenCalled();
    expect(connections.saveConnection).toHaveBeenCalledWith({
      ...connection,
      status: 'needs_reauth',
      updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/),
    });
  });

  it('keeps the original error and status on transient refresh failures', async () => {
    const { service, connections, oauth } = fixture();
    const failure = new GoogleOAuthError('Google token refresh failed');
    oauth.refreshAccessToken.mockRejectedValueOnce(failure);

    await expect(service.getAccessToken(connection)).rejects.toBe(failure);
    expect(connections.saveConnection).not.toHaveBeenCalled();
  });

  it('still throws needs_reauth when persisting the status fails', async () => {
    const { service, connections, oauth } = fixture();
    oauth.refreshAccessToken.mockRejectedValueOnce(
      new GoogleOAuthError('Google refresh token is invalid', 'invalid_grant'),
    );
    connections.saveConnection.mockRejectedValueOnce(new Error('DynamoDB unavailable'));

    await expect(service.getAccessToken(connection)).rejects.toBeInstanceOf(ConnectionNeedsReauthError);
  });
});
