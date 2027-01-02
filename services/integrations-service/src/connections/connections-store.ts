import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import {
  connectionKey,
  decodeConnectionItem,
  decodeGoogleLinkItem,
  encodeConnectionItem,
  encodeGoogleLinkItem,
  googleLinkKey,
  isUuid,
  type ConnectionRecord,
  type Item,
} from './connection-record';
import { isAmbiguousWrite, isRetryableCancellation, writeTransaction } from '../database/dynamo-transactions';

export class ConnectionLinkConflictError extends Error {
  constructor(readonly connectionId: string) {
    super('A connection already exists for this Google account');
  }
}

export interface SaveConnectionResult {
  connection: ConnectionRecord;
  created: boolean;
}

export class ConnectionsStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  private async get(Key: Item) {
    const { Item } = await this.client.send(new GetItemCommand({ TableName: this.table, Key, ConsistentRead: true }), {
      abortSignal: AbortSignal.timeout(2_000),
    });
    return Item;
  }

  async findById(userId: string, connectionId: string): Promise<ConnectionRecord | undefined> {
    if (!isUuid(userId) || !isUuid(connectionId)) return undefined;
    const item = await this.get(connectionKey(userId, connectionId));
    return item ? decodeConnectionItem(item) : undefined;
  }

  async findByGoogleAccount(userId: string, providerAccountId: string): Promise<ConnectionRecord | undefined> {
    if (!isUuid(userId)) return undefined;
    let linkKey: Item;
    try {
      linkKey = googleLinkKey(userId, providerAccountId);
    } catch {
      return undefined;
    }
    const linkItem = await this.get(linkKey);
    if (!linkItem) return undefined;
    const link = decodeGoogleLinkItem(linkItem);
    const connection = await this.findById(link.userId, link.connectionId);
    if (!connection) throw new Error('Invalid integration connection link');
    return connection;
  }

  async listByUser(userId: string): Promise<ConnectionRecord[]> {
    if (!isUuid(userId)) return [];
    const connections: ConnectionRecord[] = [];
    let ExclusiveStartKey: Item | undefined;
    do {
      const response = await this.client.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': { S: `USER#${userId}` },
            ':prefix': { S: 'CONNECTION#' },
          },
          ConsistentRead: true,
          ...(ExclusiveStartKey ? { ExclusiveStartKey } : {}),
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
      for (const item of response.Items ?? []) connections.push(decodeConnectionItem(item));
      ExclusiveStartKey = response.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return connections;
  }

  async saveConnection(record: ConnectionRecord): Promise<SaveConnectionResult> {
    for (let attempt = 0; attempt <= 1; attempt++) {
      const linkItem = await this.get(googleLinkKey(record.userId, record.providerAccountId));
      if (linkItem) {
        const link = decodeGoogleLinkItem(linkItem);
        if (link.connectionId !== record.connectionId) {
          throw new ConnectionLinkConflictError(link.connectionId);
        }
        const existingItem = await this.get(connectionKey(record.userId, record.connectionId));
        if (!existingItem) throw new Error('Invalid integration connection link');
        const existing = decodeConnectionItem(existingItem);
        if (
          existing.userId !== record.userId ||
          existing.provider !== record.provider ||
          existing.providerAccountId !== record.providerAccountId
        ) {
          throw new Error('Invalid integration connection link');
        }
        const next: ConnectionRecord = { ...record, linkedAt: existing.linkedAt };
        await writeTransaction(this.client, [
          {
            Put: {
              TableName: this.table,
              Item: encodeConnectionItem(next),
              ConditionExpression: 'attribute_exists(pk)',
            },
          },
        ]);
        return { connection: next, created: false };
      }

      try {
        await writeTransaction(this.client, [
          {
            Put: {
              TableName: this.table,
              Item: encodeConnectionItem(record),
              ConditionExpression: 'attribute_not_exists(pk)',
            },
          },
          {
            Put: {
              TableName: this.table,
              Item: encodeGoogleLinkItem({
                userId: record.userId,
                providerAccountId: record.providerAccountId,
                connectionId: record.connectionId,
              }),
              ConditionExpression: 'attribute_not_exists(pk)',
            },
          },
        ]);
        return { connection: record, created: true };
      } catch (error) {
        if (
          attempt === 0 &&
          (isRetryableCancellation(error) ||
            isAmbiguousWrite(error) ||
            error instanceof ConditionalCheckFailedException)
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new Error('Unable to save integration connection');
  }

  async updateConnectionScopes(
    userId: string,
    connectionId: string,
    scopes: readonly string[],
    updatedAt: string,
  ): Promise<ConnectionRecord | undefined> {
    if (!isUuid(userId) || !isUuid(connectionId)) return undefined;
    try {
      const { Attributes } = await this.client.send(
        new UpdateItemCommand({
          TableName: this.table,
          Key: connectionKey(userId, connectionId),
          UpdateExpression: 'SET scopes = :scopes, updatedAt = :updatedAt',
          ConditionExpression: 'attribute_exists(pk)',
          ExpressionAttributeValues: {
            ':scopes': { L: scopes.map((scope) => ({ S: scope })) },
            ':updatedAt': { S: updatedAt },
          },
          ReturnValues: 'ALL_NEW',
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
      return Attributes ? decodeConnectionItem(Attributes) : undefined;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return undefined;
      throw error;
    }
  }

  async deleteConnection(userId: string, connectionId: string): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(connectionId)) return false;
    const existingItem = await this.get(connectionKey(userId, connectionId));
    if (!existingItem) return false;
    const existing = decodeConnectionItem(existingItem);
    try {
      await writeTransaction(this.client, [
        {
          Delete: {
            TableName: this.table,
            Key: connectionKey(userId, connectionId),
            ConditionExpression: 'attribute_exists(pk)',
          },
        },
        {
          Delete: {
            TableName: this.table,
            Key: googleLinkKey(userId, existing.providerAccountId),
            ConditionExpression: 'attribute_exists(pk) AND connectionId = :connectionId',
            ExpressionAttributeValues: { ':connectionId': { S: connectionId } },
          },
        },
      ]);
      return true;
    } catch (error) {
      if (isRetryableCancellation(error)) {
        const current = await this.get(connectionKey(userId, connectionId));
        if (!current) return false;
      }
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }
}
