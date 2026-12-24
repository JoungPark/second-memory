import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
} from '@aws-sdk/client-dynamodb';
import { GmailSyncStore, SYNC_LEASE_TTL_MS, type GmailMessageRecord } from './gmail-sync-store';

const userId = '00000000-0000-4000-8000-000000000001';
const otherUserId = '00000000-0000-4000-8000-000000000002';
const providerAccountId = '123456789012345678901';
const messageId = '18c2abcdef';
const chargeId = '00000000-0000-4000-8000-000000000003';

const record: GmailMessageRecord = {
  userId,
  providerAccountId,
  messageId,
  status: 'summarized',
  chargeId,
  generatedContent: 'Generated memory',
  subject: 'Invoice',
  sender: 'billing@example.com',
  occurredAt: '2026-12-20T10:00:00.000000Z',
  lastError: 'llm_failed',
  updatedAt: '2026-12-24T00:00:00.000000Z',
};

function fixture() {
  const send = jest.fn();
  const store = new GmailSyncStore({ send } as unknown as DynamoDBClient, 'integration-data');
  return { send, store };
}

describe('GmailSyncStore', () => {
  it('round-trips per-message records under the user partition', async () => {
    const { send, store } = fixture();
    send.mockResolvedValueOnce({});
    await store.saveMessageRecord(record);
    const put = send.mock.calls[0][0] as PutItemCommand;
    expect(put).toBeInstanceOf(PutItemCommand);
    expect(put.input.Item).toMatchObject({
      pk: { S: `USER#${userId}` },
      sk: { S: `ITEM#gmail#${providerAccountId}#${messageId}` },
      status: { S: 'summarized' },
      chargeId: { S: chargeId },
      generatedContent: { S: 'Generated memory' },
    });

    send.mockResolvedValueOnce({ Item: put.input.Item });
    await expect(store.getMessageRecord(userId, providerAccountId, messageId)).resolves.toEqual(record);
    const get = send.mock.calls[1][0] as GetItemCommand;
    expect(get).toBeInstanceOf(GetItemCommand);
    expect(get.input).toMatchObject({
      TableName: 'integration-data',
      ConsistentRead: true,
      Key: { pk: { S: `USER#${userId}` }, sk: { S: `ITEM#gmail#${providerAccountId}#${messageId}` } },
    });
  });

  it('returns undefined for missing or malformed record keys', async () => {
    const { send, store } = fixture();
    send.mockResolvedValueOnce({});
    await expect(store.getMessageRecord(userId, providerAccountId, messageId)).resolves.toBeUndefined();
    await expect(store.getMessageRecord('not-a-uuid', providerAccountId, messageId)).resolves.toBeUndefined();
    await expect(store.getMessageRecord(userId, 'bad account', messageId)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('acquires a lease only when absent or expired and releases only its own lease', async () => {
    const { send, store } = fixture();
    const leaseId = '00000000-0000-4000-8000-000000000004';
    send.mockResolvedValueOnce({});
    await expect(store.acquireLease(userId, providerAccountId, leaseId, 1_000, SYNC_LEASE_TTL_MS)).resolves.toBe(true);
    const put = send.mock.calls[0][0] as PutItemCommand;
    expect(put).toBeInstanceOf(PutItemCommand);
    expect(put.input).toMatchObject({
      TableName: 'integration-data',
      ConditionExpression: 'attribute_not_exists(pk) OR expiresAt <= :now',
      ExpressionAttributeValues: { ':now': { N: '1000' } },
      Item: {
        pk: { S: `USER#${userId}` },
        sk: { S: `SYNC#gmail#${providerAccountId}` },
        leaseId: { S: leaseId },
        expiresAt: { N: String(1_000 + SYNC_LEASE_TTL_MS) },
      },
    });

    send.mockRejectedValueOnce(new ConditionalCheckFailedException({ $metadata: {}, message: 'held' }));
    await expect(store.acquireLease(userId, providerAccountId, leaseId, 1_000, SYNC_LEASE_TTL_MS)).resolves.toBe(false);

    send.mockResolvedValueOnce({});
    await store.releaseLease(userId, providerAccountId, leaseId);
    const remove = send.mock.calls[2][0] as DeleteItemCommand;
    expect(remove).toBeInstanceOf(DeleteItemCommand);
    expect(remove.input).toMatchObject({
      ConditionExpression: 'attribute_exists(pk) AND leaseId = :leaseId',
      ExpressionAttributeValues: { ':leaseId': { S: leaseId } },
      Key: { pk: { S: `USER#${userId}` }, sk: { S: `SYNC#gmail#${providerAccountId}` } },
    });

    send.mockRejectedValueOnce(new ConditionalCheckFailedException({ $metadata: {}, message: 'lost' }));
    await expect(store.releaseLease(userId, providerAccountId, leaseId)).resolves.toBeUndefined();
  });

  it('keeps shared Gmail message records separate per user', async () => {
    const { send, store } = fixture();
    send.mockResolvedValue({});
    await store.saveMessageRecord(record);
    await store.saveMessageRecord({ ...record, userId: otherUserId });
    const [first, second] = send.mock.calls.map((call) => (call[0] as PutItemCommand).input.Item);
    expect(first?.pk?.S).toBe(`USER#${userId}`);
    expect(second?.pk?.S).toBe(`USER#${otherUserId}`);
    expect(first?.sk?.S).toBe(second?.sk?.S);
  });
});
