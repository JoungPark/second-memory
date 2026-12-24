import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  type AttributeValue,
} from '@aws-sdk/client-dynamodb';
import { isUuid } from '../connections/connection-record';

export type GmailMessageStatus = 'pending' | 'summarized' | 'done' | 'failed';

export interface GmailMessageRecord {
  userId: string;
  providerAccountId: string;
  messageId: string;
  status: GmailMessageStatus;
  chargeId: string;
  generatedContent?: string;
  memoryId?: string;
  subject?: string;
  sender?: string;
  occurredAt?: string;
  lastError?: string;
  updatedAt: string;
}

export const SYNC_LEASE_TTL_MS = 90_000;

type Item = Record<string, AttributeValue>;
const MESSAGE_STATUSES: readonly GmailMessageStatus[] = ['pending', 'summarized', 'done', 'failed'];
const SEGMENT = /^[A-Za-z0-9._-]{1,255}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function invalidItem(): never {
  throw new Error('Invalid DynamoDB integration item');
}

function requiredString(item: Item, field: string): string {
  const value = item[field]?.S;
  if (!value) invalidItem();
  return value;
}

function optionalString(item: Item, field: string): string | undefined {
  const attribute = item[field];
  if (attribute === undefined) return undefined;
  if (typeof attribute.S !== 'string') invalidItem();
  return attribute.S;
}

function segment(value: string): string {
  if (!SEGMENT.test(value)) invalidItem();
  return value;
}

function instant(value: string): string {
  if (!INSTANT.test(value)) invalidItem();
  const milliseconds = new Date(`${value.slice(0, 23)}Z`).getTime();
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 23) !== value.slice(0, 23)) {
    invalidItem();
  }
  return value;
}

function messageStatus(value: string): GmailMessageStatus {
  if (!MESSAGE_STATUSES.includes(value as GmailMessageStatus)) invalidItem();
  return value as GmailMessageStatus;
}

function itemKey(userId: string, sortKey: string): Item {
  return { pk: { S: `USER#${userId}` }, sk: { S: sortKey } };
}

function messageKey(userId: string, providerAccountId: string, messageId: string): Item {
  if (!isUuid(userId)) invalidItem();
  return itemKey(userId, `ITEM#gmail#${segment(providerAccountId)}#${segment(messageId)}`);
}

function leaseKey(userId: string, providerAccountId: string): Item {
  if (!isUuid(userId)) invalidItem();
  return itemKey(userId, `SYNC#gmail#${segment(providerAccountId)}`);
}

function decodeMessageItem(item: Item): GmailMessageRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('USER#') || !sk.startsWith('ITEM#gmail#')) invalidItem();
  const userId = pk.slice('USER#'.length);
  if (!isUuid(userId)) invalidItem();
  const parts = sk.slice('ITEM#gmail#'.length).split('#');
  if (parts.length !== 2) invalidItem();
  const providerAccountId = segment(parts[0]);
  const messageId = segment(parts[1]);
  const status = messageStatus(requiredString(item, 'status'));
  const chargeId = requiredString(item, 'chargeId');
  if (!isUuid(chargeId)) invalidItem();
  const generatedContent = optionalString(item, 'generatedContent');
  const memoryId = optionalString(item, 'memoryId');
  const subject = optionalString(item, 'subject');
  const sender = optionalString(item, 'sender');
  const occurredAt = optionalString(item, 'occurredAt');
  const lastError = optionalString(item, 'lastError');
  if (occurredAt !== undefined) instant(occurredAt);
  return {
    userId,
    providerAccountId,
    messageId,
    status,
    chargeId,
    ...(generatedContent === undefined ? {} : { generatedContent }),
    ...(memoryId === undefined ? {} : { memoryId }),
    ...(subject === undefined ? {} : { subject }),
    ...(sender === undefined ? {} : { sender }),
    ...(occurredAt === undefined ? {} : { occurredAt }),
    ...(lastError === undefined ? {} : { lastError }),
    updatedAt: instant(requiredString(item, 'updatedAt')),
  };
}

function encodeMessageItem(record: GmailMessageRecord): Item {
  if (!isUuid(record.userId) || !isUuid(record.chargeId)) invalidItem();
  messageStatus(record.status);
  instant(record.updatedAt);
  if (record.occurredAt !== undefined) instant(record.occurredAt);
  return {
    ...messageKey(record.userId, record.providerAccountId, record.messageId),
    status: { S: record.status },
    chargeId: { S: record.chargeId },
    ...(record.generatedContent === undefined ? {} : { generatedContent: { S: record.generatedContent } }),
    ...(record.memoryId === undefined ? {} : { memoryId: { S: record.memoryId } }),
    ...(record.subject === undefined ? {} : { subject: { S: record.subject } }),
    ...(record.sender === undefined ? {} : { sender: { S: record.sender } }),
    ...(record.occurredAt === undefined ? {} : { occurredAt: { S: record.occurredAt } }),
    ...(record.lastError === undefined ? {} : { lastError: { S: record.lastError } }),
    updatedAt: { S: record.updatedAt },
  };
}

export class GmailSyncStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  async getMessageRecord(
    userId: string,
    providerAccountId: string,
    messageId: string,
  ): Promise<GmailMessageRecord | undefined> {
    let key: Item;
    try {
      key = messageKey(userId, providerAccountId, messageId);
    } catch {
      return undefined;
    }
    const { Item } = await this.client.send(
      new GetItemCommand({ TableName: this.table, Key: key, ConsistentRead: true }),
      { abortSignal: AbortSignal.timeout(2_000) },
    );
    return Item ? decodeMessageItem(Item) : undefined;
  }

  async saveMessageRecord(record: GmailMessageRecord): Promise<void> {
    await this.client.send(new PutItemCommand({ TableName: this.table, Item: encodeMessageItem(record) }), {
      abortSignal: AbortSignal.timeout(2_000),
    });
  }

  async acquireLease(
    userId: string,
    providerAccountId: string,
    leaseId: string,
    nowMs = Date.now(),
    ttlMs = SYNC_LEASE_TTL_MS,
  ): Promise<boolean> {
    if (!isUuid(leaseId)) throw new Error('Invalid sync lease ID');
    const item: Item = {
      ...leaseKey(userId, providerAccountId),
      leaseId: { S: leaseId },
      expiresAt: { N: String(nowMs + ttlMs) },
    };
    try {
      await this.client.send(
        new PutItemCommand({
          TableName: this.table,
          Item: item,
          ConditionExpression: 'attribute_not_exists(pk) OR expiresAt <= :now',
          ExpressionAttributeValues: { ':now': { N: String(nowMs) } },
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async releaseLease(userId: string, providerAccountId: string, leaseId: string): Promise<void> {
    if (!isUuid(leaseId)) throw new Error('Invalid sync lease ID');
    try {
      await this.client.send(
        new DeleteItemCommand({
          TableName: this.table,
          Key: leaseKey(userId, providerAccountId),
          ConditionExpression: 'attribute_exists(pk) AND leaseId = :leaseId',
          ExpressionAttributeValues: { ':leaseId': { S: leaseId } },
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return;
      throw error;
    }
  }
}
