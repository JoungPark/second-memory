import { DecryptCommand, EncryptCommand, KMSClient } from '@aws-sdk/client-kms';

export interface TokenEncryptionContext {
  userId: string;
  provider: string;
  providerAccountId: string;
  connectionId: string;
}

export interface EncryptedToken {
  ciphertext: string;
  keyId: string;
}

export function tokenEncryptionContext(context: TokenEncryptionContext): Record<string, string> {
  for (const [field, value] of Object.entries(context)) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`Token encryption context field ${field} is required`);
    }
  }
  return {
    userId: context.userId,
    provider: context.provider,
    providerAccountId: context.providerAccountId,
    connectionId: context.connectionId,
  };
}

export class TokenCipher {
  constructor(
    private readonly client: KMSClient,
    private readonly keyArn: string,
  ) {
    if (!keyArn.trim()) throw new Error('Token encryption KMS key is required');
  }

  async encrypt(refreshToken: string, context: TokenEncryptionContext): Promise<EncryptedToken> {
    if (!refreshToken) throw new Error('Refresh token is required');
    const result = (await this.client.send(
      new EncryptCommand({
        KeyId: this.keyArn,
        Plaintext: Buffer.from(refreshToken, 'utf8'),
        EncryptionContext: tokenEncryptionContext(context),
      }),
      { abortSignal: AbortSignal.timeout(2_000) },
    )) as { CiphertextBlob?: Uint8Array; KeyId?: string };
    if (!result.CiphertextBlob) throw new Error('KMS returned no ciphertext');
    return {
      ciphertext: Buffer.from(result.CiphertextBlob).toString('base64'),
      keyId: result.KeyId ?? this.keyArn,
    };
  }

  async decrypt(encrypted: EncryptedToken, context: TokenEncryptionContext): Promise<string> {
    if (!encrypted.ciphertext || !encrypted.keyId) throw new Error('Encrypted token is required');
    const result = (await this.client.send(
      new DecryptCommand({
        KeyId: encrypted.keyId,
        CiphertextBlob: Buffer.from(encrypted.ciphertext, 'base64'),
        EncryptionContext: tokenEncryptionContext(context),
      }),
      { abortSignal: AbortSignal.timeout(2_000) },
    )) as { Plaintext?: Uint8Array };
    if (!result.Plaintext) throw new Error('KMS returned no plaintext');
    return Buffer.from(result.Plaintext).toString('utf8');
  }
}
