import { Injectable, Logger } from '@nestjs/common';
import { toInstant, type ConnectionRecord } from './connection-record';
import { DynamoConnectionsStore } from './dynamo-connections-store';
import { GoogleOAuthClient, GoogleOAuthError } from './google-oauth.client';
import { TokenCipher } from './token-cipher';

export class ConnectionNeedsReauthError extends Error {
  constructor() {
    super('Google connection needs to be reconnected');
    this.name = 'ConnectionNeedsReauthError';
  }
}

@Injectable()
export class GoogleTokenService {
  private readonly logger = new Logger(GoogleTokenService.name);

  constructor(
    private readonly connections: DynamoConnectionsStore,
    private readonly cipher: TokenCipher,
    private readonly oauth: GoogleOAuthClient,
  ) {}

  async getAccessToken(connection: ConnectionRecord): Promise<string> {
    const context = {
      userId: connection.userId,
      provider: connection.provider,
      providerAccountId: connection.providerAccountId,
      connectionId: connection.connectionId,
    };
    const refreshToken = await this.cipher.decrypt(
      { ciphertext: connection.refreshTokenCiphertext, keyId: connection.refreshTokenKeyId },
      context,
    );
    try {
      const grant = await this.oauth.refreshAccessToken(refreshToken);
      if (grant.refreshToken && grant.refreshToken !== refreshToken) {
        const encrypted = await this.cipher.encrypt(grant.refreshToken, context);
        await this.connections.saveConnection({
          ...connection,
          refreshTokenCiphertext: encrypted.ciphertext,
          refreshTokenKeyId: encrypted.keyId,
          updatedAt: toInstant(),
        });
      }
      return grant.accessToken;
    } catch (error) {
      if (error instanceof GoogleOAuthError && error.code === 'invalid_grant') {
        try {
          await this.connections.saveConnection({
            ...connection,
            status: 'needs_reauth',
            updatedAt: toInstant(),
          });
        } catch (saveError) {
          this.logger.warn(
            `Unable to persist needs_reauth status: ${saveError instanceof Error ? saveError.name : 'UnknownError'}`,
          );
        }
        throw new ConnectionNeedsReauthError();
      }
      throw error;
    }
  }
}
