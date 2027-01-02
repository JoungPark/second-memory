import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type TransactWriteItem,
} from '@aws-sdk/client-dynamodb';
import { type ConnectionRecord, type Item } from './connection-record';
import { ConnectionLinkConflictError, ConnectionsStore } from './connections-store';

const userId = '00000000-0000-4000-8000-000000000001';
const otherUserId = '00000000-0000-4000-8000-000000000002';
const connectionId = '00000000-0000-4000-8000-000000000003';
const otherConnectionId = '00000000-0000-4000-8000-000000000004';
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

const keyOf = (item: Item) => `${item.pk?.S ?? ''}\u0000${item.sk?.S ?? ''}`;

class MemoryDynamoClient {
  readonly items = new Map<string, Item>();

  private conditionHolds(item: Item | undefined, expression: string, values: Item = {}): boolean {
    switch (expression) {
      case 'attribute_not_exists(pk)':
        return !item;
      case 'attribute_exists(pk)':
        return Boolean(item);
      case 'attribute_exists(pk) AND connectionId = :connectionId':
        return Boolean(item) && item?.connectionId?.S === values[':connectionId']?.S;
      default:
        throw new Error(`Unsupported condition: ${expression}`);
    }
  }

  private write(write: TransactWriteItem): void {
    if (write.Put?.Item) {
      const existing = this.items.get(keyOf(write.Put.Item));
      if (
        write.Put.ConditionExpression &&
        !this.conditionHolds(existing, write.Put.ConditionExpression, write.Put.ExpressionAttributeValues)
      ) {
        throw new Error('Put condition failed');
      }
      this.items.set(keyOf(write.Put.Item), structuredClone(write.Put.Item));
      return;
    }
    if (write.Delete?.Key) {
      const existing = this.items.get(keyOf(write.Delete.Key));
      if (
        write.Delete.ConditionExpression &&
        !this.conditionHolds(existing, write.Delete.ConditionExpression, write.Delete.ExpressionAttributeValues)
      ) {
        throw new Error('Delete condition failed');
      }
      this.items.delete(keyOf(write.Delete.Key));
    }
  }

  async send(command: unknown): Promise<unknown> {
    if (command instanceof GetItemCommand) {
      const item = this.items.get(keyOf(command.input.Key as Item));
      return item ? { Item: structuredClone(item) } : {};
    }
    if (command instanceof QueryCommand) {
      const pk = command.input.ExpressionAttributeValues?.[':pk']?.S;
      const prefix = command.input.ExpressionAttributeValues?.[':prefix']?.S ?? '';
      const items = [...this.items.values()]
        .filter((item) => item.pk?.S === pk && (item.sk?.S ?? '').startsWith(prefix))
        .sort((a, b) => (a.sk?.S ?? '').localeCompare(b.sk?.S ?? ''))
        .map((item) => structuredClone(item));
      return { Items: items };
    }
    if (command instanceof TransactWriteItemsCommand) {
      const writes = command.input.TransactItems ?? [];
      const snapshot = new Map([...this.items].map(([key, value]) => [key, structuredClone(value)]));
      try {
        for (const write of writes) this.write(write);
        return {};
      } catch (error) {
        this.items.clear();
        for (const [key, value] of snapshot) this.items.set(key, value);
        throw new TransactionCanceledException({
          $metadata: {},
          message: error instanceof Error ? error.message : 'Transaction canceled',
          CancellationReasons: writes.map(() => ({ Code: 'ConditionalCheckFailed' })),
        });
      }
    }
    if (command instanceof DeleteItemCommand) {
      const key = keyOf(command.input.Key as Item);
      const item = this.items.get(key);
      if (!item) {
        throw new ConditionalCheckFailedException({ $metadata: {}, message: 'Missing item' });
      }
      this.items.delete(key);
      return { Attributes: command.input.ReturnValues === 'ALL_OLD' ? structuredClone(item) : undefined };
    }
    if (command instanceof UpdateItemCommand) {
      const key = keyOf(command.input.Key as Item);
      const item = this.items.get(key);
      if (!item) {
        throw new ConditionalCheckFailedException({ $metadata: {}, message: 'Missing item' });
      }
      const values = command.input.ExpressionAttributeValues ?? {};
      const updated: Item = {
        ...item,
        scopes: values[':scopes'] as Item[string],
        updatedAt: values[':updatedAt'] as Item[string],
      };
      this.items.set(key, structuredClone(updated));
      return { Attributes: structuredClone(updated) };
    }
    throw new Error(`Unsupported command: ${String(command)}`);
  }
}

function fixture() {
  const client = new MemoryDynamoClient();
  const store = new ConnectionsStore(client as unknown as DynamoDBClient, 'integration-data');
  return { client, store };
}

describe('ConnectionsStore', () => {
  it('stores, reads, lists, and deletes a connection with its user-scoped Google link', async () => {
    const { client, store } = fixture();
    await expect(store.saveConnection(connection)).resolves.toEqual({ connection, created: true });

    await expect(store.findById(userId, connectionId)).resolves.toEqual(connection);
    await expect(store.findByGoogleAccount(userId, providerAccountId)).resolves.toEqual(connection);
    await expect(store.listByUser(userId)).resolves.toEqual([connection]);
    expect([...client.items.keys()].sort()).toEqual([
      `USER#${userId}\u0000CONNECTION#${connectionId}`,
      `USER#${userId}\u0000GOOGLE#${providerAccountId}`,
    ]);

    await expect(store.deleteConnection(userId, connectionId)).resolves.toBe(true);
    await expect(store.findById(userId, connectionId)).resolves.toBeUndefined();
    await expect(store.findByGoogleAccount(userId, providerAccountId)).resolves.toBeUndefined();
    await expect(store.listByUser(userId)).resolves.toEqual([]);
    expect(client.items.size).toBe(0);
    await expect(store.deleteConnection(userId, connectionId)).resolves.toBe(false);
  });

  it('reuses the existing connection for a same-user duplicate Google link', async () => {
    const { store } = fixture();
    const first = await store.saveConnection(connection);
    expect(first.created).toBe(true);

    const existing = await store.findByGoogleAccount(userId, providerAccountId);
    expect(existing?.connectionId).toBe(connectionId);
    const updated = await store.saveConnection({
      ...connection,
      connectionId: existing!.connectionId,
      refreshTokenCiphertext: 'cm90YXRlZA==',
      status: 'needs_reauth',
      linkedAt: '2026-12-25T00:00:00.000000Z',
      updatedAt: '2026-12-25T00:00:00.000000Z',
    });
    expect(updated).toEqual({
      connection: {
        ...connection,
        refreshTokenCiphertext: 'cm90YXRlZA==',
        status: 'needs_reauth',
        updatedAt: '2026-12-25T00:00:00.000000Z',
      },
      created: false,
    });
    await expect(store.listByUser(userId)).resolves.toHaveLength(1);

    await expect(
      store.saveConnection({
        ...connection,
        connectionId: otherConnectionId,
        refreshTokenCiphertext: 'bmV3',
      }),
    ).rejects.toEqual(new ConnectionLinkConflictError(connectionId));
  });

  it('allows different users to link the same Google account independently', async () => {
    const { client, store } = fixture();
    const alice = await store.saveConnection(connection);
    const bob = await store.saveConnection({
      ...connection,
      userId: otherUserId,
      connectionId: otherConnectionId,
      email: 'bob@example.com',
      refreshTokenCiphertext: 'Ym9i',
    });
    expect(alice.created).toBe(true);
    expect(bob.created).toBe(true);
    await expect(store.listByUser(userId)).resolves.toEqual([connection]);
    await expect(store.listByUser(otherUserId)).resolves.toEqual([
      {
        ...connection,
        userId: otherUserId,
        connectionId: otherConnectionId,
        email: 'bob@example.com',
        refreshTokenCiphertext: 'Ym9i',
      },
    ]);
    expect([...client.items.keys()].sort()).toEqual([
      `USER#${userId}\u0000CONNECTION#${connectionId}`,
      `USER#${userId}\u0000GOOGLE#${providerAccountId}`,
      `USER#${otherUserId}\u0000CONNECTION#${otherConnectionId}`,
      `USER#${otherUserId}\u0000GOOGLE#${providerAccountId}`,
    ]);

    await store.deleteConnection(userId, connectionId);
    await expect(store.findByGoogleAccount(otherUserId, providerAccountId)).resolves.toMatchObject({
      connectionId: otherConnectionId,
    });
  });

  it('updates only scopes and updatedAt atomically and returns undefined for a missing connection', async () => {
    const { store } = fixture();
    await store.saveConnection(connection);

    const scopes = ['openid', 'https://www.googleapis.com/auth/userinfo.email'];
    const updated = await store.updateConnectionScopes(userId, connectionId, scopes, '2026-12-27T01:02:03.123456Z');
    expect(updated).toEqual({
      ...connection,
      scopes,
      updatedAt: '2026-12-27T01:02:03.123456Z',
    });
    await expect(store.findById(userId, connectionId)).resolves.toEqual(updated);
    await expect(
      store.updateConnectionScopes(userId, otherConnectionId, scopes, '2026-12-27T01:02:03.123456Z'),
    ).resolves.toBeUndefined();
  });

  it('keeps the same connection ID and linked time when reconnecting', async () => {
    const { store } = fixture();
    const first = await store.saveConnection(connection);
    const reconnected = await store.saveConnection({
      ...connection,
      status: 'active',
      refreshTokenCiphertext: 'cmVjb25uZWN0ZWQ=',
      updatedAt: '2026-12-26T00:00:00.000000Z',
    });
    expect(reconnected.connection.connectionId).toBe(first.connection.connectionId);
    expect(reconnected.created).toBe(false);
    expect(reconnected.connection.linkedAt).toBe(connection.linkedAt);
    expect(reconnected.connection.updatedAt).toBe('2026-12-26T00:00:00.000000Z');
    await expect(store.listByUser(userId)).resolves.toHaveLength(1);
  });
});
