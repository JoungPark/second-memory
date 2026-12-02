import type { DynamoIdentityStore } from './dynamodb/dynamo-identity-store';
import type { IdentityRecord } from './identity-record';
import type { UsersRepository } from './postgres/users.repository';
import { UsersService } from './users.service';

const userId = '00000000-0000-4000-8000-000000000001';
const tenantId = '00000000-0000-4000-8000-000000000002';
const existing = { userId, tenantId };
const legacy: IdentityRecord = {
  account: { ...existing, firebaseUid: 'fixture', createdAt: '2026-12-02T00:00:00.123456Z' },
  tenant: { tenantId, name: '', createdAt: '2026-12-02T00:00:00.654321Z' },
};

function fixture() {
  const postgres = {
    findLegacyIdentity: jest.fn(),
  };
  const dynamo = {
    findByFirebaseUid: jest.fn(),
    ensureItems: jest.fn(),
    createIdentity: jest.fn().mockResolvedValue(existing),
  };
  const service = new UsersService(postgres as unknown as UsersRepository, dynamo as unknown as DynamoIdentityStore);
  return { service, postgres, dynamo };
}

describe('UsersService store routing', () => {
  it('preserves the legacy identity on a DynamoDB miss', async () => {
    const { service, postgres, dynamo } = fixture();
    postgres.findLegacyIdentity.mockResolvedValueOnce(legacy);
    await expect(service.findOrCreateByFirebaseUid('fixture', 'changed@example.test')).resolves.toEqual(existing);
    expect(dynamo.ensureItems).toHaveBeenCalledWith(
      [
        expect.objectContaining({ userId: { S: userId } }),
        expect.objectContaining({ tenantId: { S: tenantId }, createdAt: { S: legacy.account.createdAt } }),
        expect.objectContaining({ name: { S: '' }, createdAt: { S: legacy.tenant.createdAt } }),
      ],
      expect.any(AbortSignal),
    );
    expect(dynamo.createIdentity).not.toHaveBeenCalled();
  });

  it('creates a new DynamoDB account only after a successful PostgreSQL miss', async () => {
    const { service, postgres, dynamo } = fixture();
    postgres.findLegacyIdentity.mockRejectedValueOnce(new Error('PostgreSQL unavailable'));
    await expect(service.findOrCreateByFirebaseUid('fixture')).rejects.toThrow('PostgreSQL unavailable');
    expect(dynamo.createIdentity).not.toHaveBeenCalled();
    await expect(service.findOrCreateByFirebaseUid('fixture')).resolves.toEqual(existing);
    expect(dynamo.createIdentity).toHaveBeenCalledWith(
      expect.objectContaining({ account: expect.objectContaining({ firebaseUid: 'fixture' }) }),
      expect.any(AbortSignal),
    );
  });

  it('does not interpret a DynamoDB dependency failure as an absent account', async () => {
    const { service, postgres, dynamo } = fixture();
    dynamo.findByFirebaseUid.mockRejectedValueOnce(new Error('DynamoDB unavailable'));
    await expect(service.findOrCreateByFirebaseUid('fixture')).rejects.toThrow('DynamoDB unavailable');
    expect(postgres.findLegacyIdentity).not.toHaveBeenCalled();
    expect(dynamo.createIdentity).not.toHaveBeenCalled();
  });

  it('resolves an existing DynamoDB account without querying PostgreSQL for legacy data', async () => {
    const { service, postgres, dynamo } = fixture();
    dynamo.findByFirebaseUid.mockResolvedValueOnce(existing);
    await expect(service.findOrCreateByFirebaseUid('fixture')).resolves.toEqual(existing);
    expect(postgres.findLegacyIdentity).not.toHaveBeenCalled();
    expect(dynamo.createIdentity).not.toHaveBeenCalled();
  });
});
