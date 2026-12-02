import type { DynamoIdentityStore } from './dynamodb/dynamo-identity-store';
import { UsersService } from './users.service';

const existing = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};

function fixture() {
  const dynamo = {
    findByFirebaseUid: jest.fn(),
    createIdentity: jest.fn().mockResolvedValue(existing),
  };
  return { service: new UsersService(dynamo as unknown as DynamoIdentityStore), dynamo };
}

describe('UsersService', () => {
  it('returns the existing DynamoDB account without writing', async () => {
    const { service, dynamo } = fixture();
    dynamo.findByFirebaseUid.mockResolvedValueOnce(existing);
    await expect(service.findOrCreateByFirebaseUid('fixture')).resolves.toEqual(existing);
    expect(dynamo.createIdentity).not.toHaveBeenCalled();
  });

  it('creates an account on a DynamoDB miss', async () => {
    const { service, dynamo } = fixture();
    await expect(service.findOrCreateByFirebaseUid('fixture', 'test@example.test')).resolves.toEqual(existing);
    expect(dynamo.createIdentity).toHaveBeenCalledWith(
      expect.objectContaining({
        account: expect.objectContaining({ firebaseUid: 'fixture', email: 'test@example.test' }),
      }),
      expect.any(AbortSignal),
    );
  });

  it('propagates lookup failures without creating an account', async () => {
    const { service, dynamo } = fixture();
    dynamo.findByFirebaseUid.mockRejectedValueOnce(new Error('DynamoDB unavailable'));
    await expect(service.findOrCreateByFirebaseUid('fixture')).rejects.toThrow('DynamoDB unavailable');
    expect(dynamo.createIdentity).not.toHaveBeenCalled();
  });
});
