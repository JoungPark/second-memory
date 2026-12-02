import {
  GetItemCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  type DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import type { IdentityRecord } from '../identity-record';
import { DynamoIdentityStore } from './dynamo-identity-store';
import { identityItems } from './identity-item';

const userId = '00000000-0000-4000-8000-000000000001';
const tenantId = '00000000-0000-4000-8000-000000000002';
const createdAt = '2026-12-02T00:00:00.123456Z';
const record: IdentityRecord = {
  account: { userId, tenantId, firebaseUid: 'fixture', createdAt },
  tenant: { tenantId, createdAt },
};

function fixture() {
  const send = jest.fn();
  return { send, store: new DynamoIdentityStore({ send } as unknown as DynamoDBClient, 'user-data') };
}

describe('DynamoIdentityStore', () => {
  it('reuses the entire transaction and token after an ambiguous write', async () => {
    const { store, send } = fixture();
    send
      .mockRejectedValueOnce(Object.assign(new Error('lost response'), { name: 'TimeoutError' }))
      .mockResolvedValueOnce({});
    await expect(store.createIdentity(record)).resolves.toEqual({ userId, tenantId });
    const [[first], [retry]] = send.mock.calls;
    expect(first).toBeInstanceOf(TransactWriteItemsCommand);
    expect(retry).toBe(first);
    expect(first.input.ClientRequestToken).toBeDefined();
    expect(first.input.TransactItems).toEqual(
      identityItems(record).map((Item) => ({
        Put: expect.objectContaining({ Item, ConditionExpression: 'attribute_not_exists(pk)' }),
      })),
    );
  });

  it('rereads the winning lookup and profile after a concurrent write cancellation', async () => {
    const { store, send } = fixture();
    const [lookup, profile] = identityItems(record);
    const winner = '00000000-0000-4000-8000-000000000003';
    send.mockRejectedValueOnce(
      new TransactionCanceledException({
        $metadata: {},
        message: 'Concurrent transaction',
        CancellationReasons: [{ Code: 'TransactionConflict' }],
      }),
    );
    send.mockResolvedValueOnce({ Item: { ...lookup, userId: { S: winner } } });
    send.mockResolvedValueOnce({ Item: { ...profile, pk: { S: `USER#${winner}` } } });
    await expect(store.createIdentity(record)).resolves.toEqual({ userId: winner, tenantId });
    for (const [read] of send.mock.calls.slice(1)) {
      expect(read).toBeInstanceOf(GetItemCommand);
      expect(read.input.ConsistentRead).toBe(true);
    }
  });

  it('checks an existing tenant in the transaction without overwriting it', async () => {
    const { store, send } = fixture();
    const items = identityItems(record);
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({ Item: items[2] });
    send.mockResolvedValueOnce({});
    await expect(store.ensureItems(items)).resolves.toBe('copied');
    const transaction = send.mock.calls[3][0];
    expect(transaction.input.TransactItems[2]).toHaveProperty('ConditionCheck.Key', {
      pk: items[2].pk,
      sk: items[2].sk,
    });
  });

  it('rejects a present null attribute where PostgreSQL null should have produced an absent field', async () => {
    const { store, send } = fixture();
    const [lookup, profile, tenant] = identityItems(record);
    send.mockResolvedValueOnce({ Item: lookup });
    send.mockResolvedValueOnce({ Item: { ...profile, email: { NULL: true } } });
    send.mockResolvedValueOnce({ Item: tenant });
    await expect(store.ensureItems([lookup, profile, tenant])).rejects.toThrow('Identity records conflict');
    expect(send).toHaveBeenCalledTimes(3);
  });
});
