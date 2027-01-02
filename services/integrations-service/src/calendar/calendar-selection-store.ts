import {
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  TransactionCanceledException,
  type AttributeValue,
  type TransactWriteItem,
} from '@aws-sdk/client-dynamodb';
import { createHash } from 'node:crypto';
import { isUuid, toInstant } from '../connections/connection-record';
import { writeTransaction } from '../database/dynamo-transactions';

type Item = Record<string, AttributeValue>;

const SEGMENT = /^[A-Za-z0-9._-]{1,255}$/;
const CALENDAR_KEY = /^[0-9a-f]{64}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export interface CalendarSelectionInput {
  calendarId: string;
  summary: string;
  timeZone: string;
  primary: boolean;
}

export interface SelectedCalendarRecord extends CalendarSelectionInput {
  userId: string;
  providerAccountId: string;
  updatedAt: string;
}

export interface CalendarSelectionStateRecord {
  userId: string;
  providerAccountId: string;
  selectionInitialized: boolean;
  updatedAt: string;
}

export function calendarKeyFor(calendarId: string): string {
  return createHash('sha256').update(calendarId).digest('hex');
}

function invalidItem(): never {
  throw new Error('Invalid DynamoDB integration item');
}

function requiredString(item: Item, field: string, maxLength = 1024): string {
  const value = item[field]?.S;
  if (typeof value !== 'string' || !value || value.length > maxLength) invalidItem();
  return value;
}

function requiredBoolean(item: Item, field: string): boolean {
  const value = item[field]?.BOOL;
  if (typeof value !== 'boolean') invalidItem();
  return value;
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

function boundedString(value: string, maxLength: number): string {
  if (typeof value !== 'string' || !value || value.length > maxLength) invalidItem();
  return value;
}

function userPartition(userId: string): Item {
  if (!isUuid(userId)) invalidItem();
  return { pk: { S: `USER#${userId}` } };
}

function stateKey(userId: string, providerAccountId: string): Item {
  return {
    ...userPartition(userId),
    sk: { S: `CALSTATE#${segment(providerAccountId)}` },
  };
}

function selectedCalendarKey(userId: string, providerAccountId: string, calendarKey: string): Item {
  if (!CALENDAR_KEY.test(calendarKey)) invalidItem();
  return {
    ...userPartition(userId),
    sk: { S: `CAL#${segment(providerAccountId)}#${calendarKey}` },
  };
}

function selectedRecord(
  userId: string,
  providerAccountId: string,
  calendar: CalendarSelectionInput,
  updatedAt: string,
): SelectedCalendarRecord {
  if (!isUuid(userId)) invalidItem();
  segment(providerAccountId);
  instant(updatedAt);
  if (typeof calendar.primary !== 'boolean') invalidItem();
  return {
    userId,
    providerAccountId,
    calendarId: boundedString(calendar.calendarId, 1024),
    summary: boundedString(calendar.summary, 1024),
    timeZone: boundedString(calendar.timeZone, 100),
    primary: calendar.primary,
    updatedAt,
  };
}

function encodeStateItem(record: CalendarSelectionStateRecord): Item {
  if (typeof record.selectionInitialized !== 'boolean') invalidItem();
  instant(record.updatedAt);
  return {
    ...stateKey(record.userId, record.providerAccountId),
    selectionInitialized: { BOOL: record.selectionInitialized },
    updatedAt: { S: record.updatedAt },
  };
}

function decodeStateItem(item: Item): CalendarSelectionStateRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('USER#') || !sk.startsWith('CALSTATE#')) invalidItem();
  const userId = pk.slice('USER#'.length);
  if (!isUuid(userId)) invalidItem();
  return {
    userId,
    providerAccountId: segment(sk.slice('CALSTATE#'.length)),
    selectionInitialized: requiredBoolean(item, 'selectionInitialized'),
    updatedAt: instant(requiredString(item, 'updatedAt')),
  };
}

function encodeSelectedCalendarItem(record: SelectedCalendarRecord): Item {
  const calendarId = boundedString(record.calendarId, 1024);
  const validated = selectedRecord(
    record.userId,
    record.providerAccountId,
    { ...record, calendarId },
    record.updatedAt,
  );
  return {
    ...selectedCalendarKey(record.userId, record.providerAccountId, calendarKeyFor(calendarId)),
    calendarId: { S: validated.calendarId },
    summary: { S: validated.summary },
    timeZone: { S: validated.timeZone },
    primary: { BOOL: validated.primary },
    updatedAt: { S: validated.updatedAt },
  };
}

function decodeSelectedCalendarItem(item: Item): SelectedCalendarRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('USER#') || !sk.startsWith('CAL#')) invalidItem();
  const userId = pk.slice('USER#'.length);
  if (!isUuid(userId)) invalidItem();
  const parts = sk.slice('CAL#'.length).split('#');
  if (parts.length !== 2) invalidItem();
  const providerAccountId = segment(parts[0] ?? '');
  const calendarKey = parts[1] ?? '';
  if (!CALENDAR_KEY.test(calendarKey)) invalidItem();

  const calendarId = requiredString(item, 'calendarId');
  if (calendarKeyFor(calendarId) !== calendarKey) invalidItem();

  return {
    userId,
    providerAccountId,
    calendarId,
    summary: requiredString(item, 'summary'),
    timeZone: requiredString(item, 'timeZone', 100),
    primary: requiredBoolean(item, 'primary'),
    updatedAt: instant(requiredString(item, 'updatedAt')),
  };
}

export class CalendarSelectionStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  async getSelectionState(
    userId: string,
    providerAccountId: string,
  ): Promise<CalendarSelectionStateRecord | undefined> {
    let key: Item;
    try {
      key = stateKey(userId, providerAccountId);
    } catch {
      return undefined;
    }
    const { Item } = await this.client.send(
      new GetItemCommand({ TableName: this.table, Key: key, ConsistentRead: true }),
      { abortSignal: AbortSignal.timeout(2_000) },
    );
    return Item ? decodeStateItem(Item) : undefined;
  }

  async listSelectedCalendars(userId: string, providerAccountId: string): Promise<SelectedCalendarRecord[]> {
    let pk: string;
    let prefix: string;
    try {
      userPartition(userId);
      pk = `USER#${userId}`;
      prefix = `CAL#${segment(providerAccountId)}#`;
    } catch {
      return [];
    }

    const records: SelectedCalendarRecord[] = [];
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
      for (const item of response.Items ?? []) records.push(decodeSelectedCalendarItem(item));
      ExclusiveStartKey = response.LastEvaluatedKey;
    } while (ExclusiveStartKey);

    return records.sort(
      (left, right) => Number(right.primary) - Number(left.primary) || left.calendarId.localeCompare(right.calendarId),
    );
  }

  async initializeSelection(
    userId: string,
    providerAccountId: string,
    primaryCalendar: CalendarSelectionInput,
    now: Date = new Date(),
  ): Promise<boolean> {
    const existing = await this.getSelectionState(userId, providerAccountId);
    if (existing) return false;

    const updatedAt = toInstant(now);
    const stateItem = encodeStateItem({
      userId,
      providerAccountId,
      selectionInitialized: true,
      updatedAt,
    });
    const primaryItem = encodeSelectedCalendarItem(
      selectedRecord(userId, providerAccountId, primaryCalendar, updatedAt),
    );

    try {
      await writeTransaction(this.client, [
        {
          Put: {
            TableName: this.table,
            Item: stateItem,
            ConditionExpression: 'attribute_not_exists(pk)',
          },
        },
        {
          Put: {
            TableName: this.table,
            Item: primaryItem,
          },
        },
      ]);
      return true;
    } catch (error) {
      if (error instanceof TransactionCanceledException) {
        if (await this.getSelectionState(userId, providerAccountId)) return false;
      }
      throw error;
    }
  }

  async clearSelection(userId: string, providerAccountId: string): Promise<void> {
    const current = await this.listSelectedCalendars(userId, providerAccountId);
    const writes: TransactWriteItem[] = [
      {
        Delete: {
          TableName: this.table,
          Key: stateKey(userId, providerAccountId),
        },
      },
    ];
    for (const record of current) {
      writes.push({
        Delete: {
          TableName: this.table,
          Key: selectedCalendarKey(userId, providerAccountId, calendarKeyFor(record.calendarId)),
        },
      });
    }
    await writeTransaction(this.client, writes);
  }

  async replaceSelection(
    userId: string,
    providerAccountId: string,
    calendars: CalendarSelectionInput[],
    now: Date = new Date(),
  ): Promise<void> {
    const updatedAt = toInstant(now);
    const next = new Map<string, SelectedCalendarRecord>();
    for (const calendar of calendars) {
      const record = selectedRecord(userId, providerAccountId, calendar, updatedAt);
      next.set(record.calendarId, record);
    }

    const current = await this.listSelectedCalendars(userId, providerAccountId);
    const writes: TransactWriteItem[] = [
      {
        Put: {
          TableName: this.table,
          Item: encodeStateItem({
            userId,
            providerAccountId,
            selectionInitialized: true,
            updatedAt,
          }),
        },
      },
    ];
    for (const record of next.values()) {
      writes.push({ Put: { TableName: this.table, Item: encodeSelectedCalendarItem(record) } });
    }
    for (const record of current) {
      if (!next.has(record.calendarId)) {
        writes.push({
          Delete: {
            TableName: this.table,
            Key: selectedCalendarKey(userId, providerAccountId, calendarKeyFor(record.calendarId)),
          },
        });
      }
    }

    await writeTransaction(this.client, writes);
  }
}
