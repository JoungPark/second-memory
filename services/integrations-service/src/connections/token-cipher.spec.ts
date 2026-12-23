import { DecryptCommand, EncryptCommand, KMSClient } from '@aws-sdk/client-kms';
import { TokenCipher, tokenEncryptionContext } from './token-cipher';

const keyArn = 'arn:aws:kms:ap-southeast-2:123456789012:key/test';
const context = {
  userId: '00000000-0000-4000-8000-000000000001',
  provider: 'google',
  providerAccountId: '123456789012345678901',
  connectionId: '00000000-0000-4000-8000-000000000003',
};

function fixture() {
  const send = jest.fn();
  const cipher = new TokenCipher({ send } as unknown as KMSClient, keyArn);
  return { cipher, send };
}

describe('TokenCipher', () => {
  it('encrypts a refresh token with the full encryption context and returns base64 ciphertext', async () => {
    const { cipher, send } = fixture();
    send.mockResolvedValueOnce({
      CiphertextBlob: Buffer.from([1, 2, 3]),
      KeyId: 'arn:aws:kms:ap-southeast-2:123456789012:key/response',
    });
    await expect(cipher.encrypt('refresh-token', context)).resolves.toEqual({
      ciphertext: Buffer.from([1, 2, 3]).toString('base64'),
      keyId: 'arn:aws:kms:ap-southeast-2:123456789012:key/response',
    });
    const command = send.mock.calls[0][0] as EncryptCommand;
    expect(command).toBeInstanceOf(EncryptCommand);
    expect(command.input).toEqual({
      KeyId: keyArn,
      Plaintext: Buffer.from('refresh-token', 'utf8'),
      EncryptionContext: context,
    });
  });

  it('decrypts using the stored key ID, ciphertext, and the same encryption context', async () => {
    const { cipher, send } = fixture();
    send.mockResolvedValueOnce({ Plaintext: Buffer.from('refresh-token', 'utf8') });
    await expect(
      cipher.decrypt({ ciphertext: Buffer.from([4, 5, 6]).toString('base64'), keyId: keyArn }, context),
    ).resolves.toBe('refresh-token');
    const command = send.mock.calls[0][0] as DecryptCommand;
    expect(command).toBeInstanceOf(DecryptCommand);
    expect(command.input).toEqual({
      KeyId: keyArn,
      CiphertextBlob: Buffer.from([4, 5, 6]),
      EncryptionContext: context,
    });
  });

  it('fails before calling KMS when required context or token data is missing', async () => {
    const { cipher, send } = fixture();
    expect(() => tokenEncryptionContext({ ...context, connectionId: '' })).toThrow(
      'Token encryption context field connectionId is required',
    );
    await expect(cipher.encrypt('', context)).rejects.toThrow('Refresh token is required');
    await expect(cipher.encrypt('refresh-token', { ...context, userId: ' ' })).rejects.toThrow(
      'Token encryption context field userId is required',
    );
    await expect(cipher.decrypt({ ciphertext: '', keyId: keyArn }, context)).rejects.toThrow(
      'Encrypted token is required',
    );
    expect(send).not.toHaveBeenCalled();
    expect(() => new TokenCipher({ send } as unknown as KMSClient, ' ')).toThrow(
      'Token encryption KMS key is required',
    );
  });

  it('rejects KMS responses without ciphertext or plaintext', async () => {
    const { cipher, send } = fixture();
    send.mockResolvedValueOnce({});
    await expect(cipher.encrypt('refresh-token', context)).rejects.toThrow('KMS returned no ciphertext');
    send.mockResolvedValueOnce({});
    await expect(cipher.decrypt({ ciphertext: 'AQID', keyId: keyArn }, context)).rejects.toThrow(
      'KMS returned no plaintext',
    );
  });
});
