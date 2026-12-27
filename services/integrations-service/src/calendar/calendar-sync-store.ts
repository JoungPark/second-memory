import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  type AttributeValue,
} from '@aws-sdk/client-dynamodb';
import { isUuid } from '../connections/connection-record';
import { calendarKeyFor } from './calendar-selection-store';

type Item = Record<string, AttributeValue>;

const SEGMENT = /^[A-Za-z0-9._-]{1,255}$/;
const HASH = /^[0-9a-f]{64}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const MAPPING_PREFIX = 'CALE#';

export const CALENDAR_SYNC_LEASE_TTL_MS = 90_000;

export type CalendarEventMappingStatus = 'synced' | 'suppressed';

export interface CalendarEventMappingRecord {
  userId: string;
  providerAccountId: string;
  calendarId: string;
  eventKey: string;
  memoryId: string;
  contentHash: string;
  startAt: string;
  endAt: string;
  status: CalendarEventMappingStatus;
  title: string;
  sourceUrl: string;
  updatedAt: string;
}

function invalidItem(): never {
  throw new Error('Invalid DynamoDB integration item');
}

function requiredString(item: Item, field: string, maxLength = 1024): string {
  const value = item[field]?.S;
  if (typeof value !== 'string' || !value || value.length > maxLength) invalidItem();
  return value;
}

function requiredText(item: Item, field: string, maxLength: number): string {
  const value = item[field]?.S;
  if (typeof value !== 'string' || value.length > maxLength) invalidItem();
  return value;
}

function segment(value: string): string {
  if (!SEGMENT.test(value)) invalidItem();
  return value;
}

function hash(value: string): string {
  if (!HASH.test(value)) invalidItem();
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

function boundedText(value: string, maxLength: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > maxLength || (!allowEmpty && value.length === 0)) invalidItem();
  return value;
}

function mappingStatus(value: string): CalendarEventMappingStatus {
  if (value !== 'synced' && value !== 'suppressed') invalidItem();
  return value;
}

function userPartition(userId: string): Item {
  if (!isUuid(userId)) invalidItem();
  return { pk: { S: `USER#${userId}` } };
}

function calendarKey(calendarId: string): string {
  boundedText(calendarId, 1024);
  return calendarKeyFor(calendarId);
}

function mappingKey(userId: string, providerAccountId: string, calendarId: string, eventKey: string): Item {
  hash(eventKey);
  return {
    ...userPartition(userId),
    sk: {
      S: `${MAPPING_PREFIX}${segment(providerAccountId)}#${calendarKey(calendarId)}#${eventKey}`,
    },
  };
}

function leaseKey(userId: string, providerAccountId: string): Item {
  return {
    ...userPartition(userId),
    sk: { S: `SYNC#calendar#${segment(providerAccountId)}` },
  };
}

function encodeMapping(record: CalendarEventMappingRecord): Item {
  hash(record.eventKey);
  hash(record.contentHash);
  if (!isUuid(record.memoryId)) invalidItem();
  instant(record.startAt);
  instant(record.endAt);
  instant(record.updatedAt);
  mappingStatus(record.status);
  return {
    ...mappingKey(record.userId, record.providerAccountId, record.calendarId, record.eventKey),
    calendarId: { S: boundedText(record.calendarId, 1024) },
    eventKey: { S: record.eventKey },
    memoryId: { S: record.memoryId },
    contentHash: { S: record.contentHash },
    startAt: { S: record.startAt },
    endAt: { S: record.endAt },
    status: { S: record.status },
    title: { S: boundedText(record.title, 1024) },
    sourceUrl: { S: boundedText(record.sourceUrl, 4096, true) },
    updatedAt: { S: record.updatedAt },
  };
}

function decodeMapping(item: Item): CalendarEventMappingRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('USER#') || !sk.startsWith(MAPPING_PREFIX)) invalidItem();
  const userId = pk.slice('USER#'.length);
  if (!isUuid(userId)) invalidItem();
  const parts = sk.slice(MAPPING_PREFIX.length).split('#');
  if (parts.length !== 3) invalidItem();
  const providerAccountId = segment(parts[0] ?? '');
  const keyCalendar = hash(parts[1] ?? '');
  const keyEvent = hash(parts[2] ?? '');

  const calendarId = requiredString(item, 'calendarId');
  if (calendarKey(calendarId) !== keyCalendar) invalidItem();
  const eventKey = hash(requiredString(item, 'eventKey', 128));
  if (eventKey !== keyEvent) invalidItem();
  const memoryId = requiredString(item, 'memoryId', 64);
  if (!isUuid(memoryId)) invalidItem();

  return {
    userId,
    providerAccountId,
    calendarId,
    eventKey,
    memoryId,
    contentHash: hash(requiredString(item, 'contentHash', 128)),
    startAt: instant(requiredString(item, 'startAt', 64)),
    endAt: instant(requiredString(item, 'endAt', 64)),
    status: mappingStatus(requiredString(item, 'status')),
    title: requiredString(item, 'title', 1024),
    sourceUrl: requiredText(item, 'sourceUrl', 4096),
    updatedAt: instant(requiredString(item, 'updatedAt', 64)),
  };
}

export class DynamoCalendarSyncStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  async getEventMapping(
    userId: string,
    providerAccountId: string,
    calendarId: string,
    eventKey: string,
  ): Promise<CalendarEventMappingRecord | undefined> {
    let key: Item;
    try {
      key = mappingKey(userId, providerAccountId, calendarId, eventKey);
    } catch {
      return undefined;
    }
    const { Item } = await this.client.send(
      new GetItemCommand({ TableName: this.table, Key: key, ConsistentRead: true }),
      { abortSignal: AbortSignal.timeout(2_000) },
    );
    return Item ? decodeMapping(Item) : undefined;
  }

  async listEventMappings(
    userId: string,
    providerAccountId: string,
    calendarId: string,
  ): Promise<CalendarEventMappingRecord[]> {
    let pk: string;
    let prefix: string;
    try {
      userPartition(userId);
      pk = `USER#${userId}`;
      prefix = `${MAPPING_PREFIX}${segment(providerAccountId)}#${calendarKey(calendarId)}#`;
    } catch {
      return [];
    }

    const records: CalendarEventMappingRecord[] = [];
    let ExclusiveStartKey: Item | undefined;
    do {
      const response = await this.client.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': { S: pk },
            ':prefix': { S: prefix },
          },
          ConsistentRead: true,
          ...(ExclusiveStartKey ? { ExclusiveStartKey } : {}),
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
      for (const item of response.Items ?? []) records.push(decodeMapping(item));
      ExclusiveStartKey = response.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return records;
  }

  async saveEventMapping(record: CalendarEventMappingRecord): Promise<void> {
    await this.client.send(new PutItemCommand({ TableName: this.table, Item: encodeMapping(record) }), {
      abortSignal: AbortSignal.timeout(2_000),
    });
  }

  async deleteEventMapping(
    userId: string,
    providerAccountId: string,
    calendarId: string,
    eventKey: string,
  ): Promise<void> {
    const key = mappingKey(userId, providerAccountId, calendarId, eventKey);
    await this.client.send(new DeleteItemCommand({ TableName: this.table, Key: key }), {
      abortSignal: AbortSignal.timeout(2_000),
    });
  }

  async acquireLease(
    userId: string,
    providerAccountId: string,
    leaseId: string,
    nowMs = Date.now(),
    ttlMs = CALENDAR_SYNC_LEASE_TTL_MS,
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
