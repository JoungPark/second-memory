import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  type AttributeValue,
} from '@aws-sdk/client-dynamodb';
import { calendarKeyFor } from './calendar-selection-store';
import {
  CALENDAR_SYNC_LEASE_TTL_MS,
  DynamoCalendarSyncStore,
  type CalendarEventMappingRecord,
} from './calendar-sync-store';

type Item = Record<string, AttributeValue>;

const userId = '00000000-0000-4000-8000-000000000001';
const otherUserId = '00000000-0000-4000-8000-000000000002';
const providerAccountId = '123456789012345678901';
const otherProviderAccountId = '999999999999999999999';
const leaseId = '00000000-0000-4000-8000-000000000003';
const otherLeaseId = '00000000-0000-4000-8000-000000000004';
const calendarId = 'alice@example.com';
const otherCalendarId = 'work@group.calendar.google.com';
const eventKey = 'a'.repeat(64);
const otherEventKey = 'c'.repeat(64);

const mapping: CalendarEventMappingRecord = {
  userId,
  providerAccountId,
  calendarId,
  eventKey,
  memoryId: '00000000-0000-4000-8000-000000000005',
  contentHash: 'b'.repeat(64),
  startAt: '2026-12-29T09:00:00.000000Z',
  endAt: '2026-12-29T10:00:00.000000Z',
  status: 'synced',
  title: 'Project review',
  sourceUrl: 'https://www.google.com/calendar/event?eid=abc',
  updatedAt: '2026-12-27T01:02:03.123000Z',
};

const keyOf = (item: Item) => `${item.pk?.S ?? ''}\u0000${item.sk?.S ?? ''}`;

class MemoryDynamoClient {
  readonly items = new Map<string, Item>();

  private putConditionHolds(existing: Item | undefined, expression: string, values: Item = {}): boolean {
    switch (expression) {
      case 'attribute_not_exists(pk)':
        return !existing;
      case 'attribute_not_exists(pk) OR expiresAt <= :now':
        return !existing || Number(existing.expiresAt?.N) <= Number(values[':now']?.N);
      default:
        throw new Error(`Unsupported put condition: ${expression}`);
    }
  }

  private deleteConditionHolds(existing: Item | undefined, expression: string, values: Item = {}): boolean {
    switch (expression) {
      case 'attribute_exists(pk) AND leaseId = :leaseId':
        return Boolean(existing) && existing?.leaseId?.S === values[':leaseId']?.S;
      default:
        throw new Error(`Unsupported delete condition: ${expression}`);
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
        .sort((left, right) => (left.sk?.S ?? '').localeCompare(right.sk?.S ?? ''))
        .map((item) => structuredClone(item));
      return { Items: items };
    }
    if (command instanceof PutItemCommand) {
      const item = command.input.Item as Item;
      const key = keyOf(item);
      const existing = this.items.get(key);
      if (
        command.input.ConditionExpression &&
        !this.putConditionHolds(existing, command.input.ConditionExpression, command.input.ExpressionAttributeValues)
      ) {
        throw new ConditionalCheckFailedException({ $metadata: {}, message: 'condition failed' });
      }
      this.items.set(key, structuredClone(item));
      return {};
    }
    if (command instanceof DeleteItemCommand) {
      const key = keyOf(command.input.Key as Item);
      const existing = this.items.get(key);
      if (
        command.input.ConditionExpression &&
        !this.deleteConditionHolds(existing, command.input.ConditionExpression, command.input.ExpressionAttributeValues)
      ) {
        throw new ConditionalCheckFailedException({ $metadata: {}, message: 'condition failed' });
      }
      if (existing) this.items.delete(key);
      return {};
    }
    throw new Error(`Unsupported command: ${String(command)}`);
  }
}

function fixture() {
  const client = new MemoryDynamoClient();
  const store = new DynamoCalendarSyncStore(client as unknown as DynamoDBClient, 'integration-data');
  return { client, store };
}

describe('DynamoCalendarSyncStore event mappings', () => {
  it('saves, reads, lists, updates, and deletes mappings keyed by account, calendar, and event', async () => {
    const { client, store } = fixture();

    await store.saveEventMapping(mapping);
    expect([...client.items.keys()]).toEqual([
      `USER#${userId}\u0000CALE#${providerAccountId}#${calendarKeyFor(calendarId)}#${eventKey}`,
    ]);
    await expect(store.getEventMapping(userId, providerAccountId, calendarId, eventKey)).resolves.toEqual(mapping);
    await expect(store.listEventMappings(userId, providerAccountId, calendarId)).resolves.toEqual([mapping]);

    const suppressed = { ...mapping, status: 'suppressed' as const, updatedAt: '2026-12-28T01:02:03.123000Z' };
    await store.saveEventMapping(suppressed);
    await expect(store.getEventMapping(userId, providerAccountId, calendarId, eventKey)).resolves.toEqual(suppressed);

    await store.deleteEventMapping(userId, providerAccountId, calendarId, eventKey);
    await expect(store.getEventMapping(userId, providerAccountId, calendarId, eventKey)).resolves.toBeUndefined();
    await expect(store.listEventMappings(userId, providerAccountId, calendarId)).resolves.toEqual([]);
    await expect(store.deleteEventMapping(userId, providerAccountId, calendarId, eventKey)).resolves.toBeUndefined();
  });

  it('isolates mappings by user, Google account, and calendar', async () => {
    const { store } = fixture();
    const records: CalendarEventMappingRecord[] = [
      mapping,
      { ...mapping, providerAccountId: otherProviderAccountId },
      { ...mapping, calendarId: otherCalendarId },
      { ...mapping, eventKey: otherEventKey },
      { ...mapping, userId: otherUserId },
    ];
    for (const record of records) await store.saveEventMapping(record);

    await expect(store.listEventMappings(userId, providerAccountId, calendarId)).resolves.toEqual([
      mapping,
      records[3],
    ]);
    await expect(store.listEventMappings(userId, otherProviderAccountId, calendarId)).resolves.toEqual([records[1]]);
    await expect(store.listEventMappings(userId, providerAccountId, otherCalendarId)).resolves.toEqual([records[2]]);
    await expect(store.getEventMapping(userId, providerAccountId, calendarId, otherEventKey)).resolves.toEqual(
      records[3],
    );
    await expect(store.listEventMappings(otherUserId, providerAccountId, calendarId)).resolves.toEqual([records[4]]);
  });

  it('returns empty results for invalid read keys and rejects invalid writes', async () => {
    const { store } = fixture();

    await expect(store.getEventMapping('not-a-uuid', providerAccountId, calendarId, eventKey)).resolves.toBeUndefined();
    await expect(store.getEventMapping(userId, 'bad account', calendarId, eventKey)).resolves.toBeUndefined();
    await expect(store.getEventMapping(userId, providerAccountId, calendarId, 'not-a-hash')).resolves.toBeUndefined();
    await expect(store.listEventMappings('not-a-uuid', providerAccountId, calendarId)).resolves.toEqual([]);
    await expect(store.listEventMappings(userId, providerAccountId, '')).resolves.toEqual([]);

    await expect(store.saveEventMapping({ ...mapping, eventKey: 'not-a-hash' })).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
    await expect(store.saveEventMapping({ ...mapping, memoryId: 'not-a-uuid' })).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
    await expect(store.saveEventMapping({ ...mapping, startAt: '2026-12-29T09:00:00Z' })).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
    await expect(store.saveEventMapping({ ...mapping, title: '' })).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
    await expect(store.saveEventMapping({ ...mapping, status: 'bad' as never })).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
  });

  it('rejects malformed stored mappings whose key does not match the stored calendar', async () => {
    const { client, store } = fixture();
    await store.saveEventMapping(mapping);
    const item = [...client.items.values()][0]!;
    item.calendarId = { S: 'tampered@example.com' };
    await expect(store.listEventMappings(userId, providerAccountId, calendarId)).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
  });
});

describe('DynamoCalendarSyncStore lease', () => {
  it('acquires only when absent or expired, and releases only its own lease', async () => {
    const { store } = fixture();
    const now = 1_000;

    await expect(store.acquireLease(userId, providerAccountId, leaseId, now, CALENDAR_SYNC_LEASE_TTL_MS)).resolves.toBe(
      true,
    );
    await expect(
      store.acquireLease(userId, providerAccountId, otherLeaseId, now, CALENDAR_SYNC_LEASE_TTL_MS),
    ).resolves.toBe(false);

    await store.releaseLease(userId, providerAccountId, otherLeaseId);
    await expect(
      store.acquireLease(userId, providerAccountId, otherLeaseId, now + CALENDAR_SYNC_LEASE_TTL_MS - 1),
    ).resolves.toBe(false);
    await expect(
      store.acquireLease(userId, providerAccountId, otherLeaseId, now + CALENDAR_SYNC_LEASE_TTL_MS),
    ).resolves.toBe(true);

    await store.releaseLease(userId, providerAccountId, leaseId);
    await expect(
      store.acquireLease(userId, providerAccountId, leaseId, now + CALENDAR_SYNC_LEASE_TTL_MS + 1),
    ).resolves.toBe(false);
    await store.releaseLease(userId, providerAccountId, otherLeaseId);
    await expect(
      store.acquireLease(userId, providerAccountId, leaseId, now + CALENDAR_SYNC_LEASE_TTL_MS + 1),
    ).resolves.toBe(true);
  });

  it('keeps leases separate per user and Google account and validates lease IDs', async () => {
    const { client, store } = fixture();
    await expect(store.acquireLease(userId, providerAccountId, leaseId, 1_000)).resolves.toBe(true);
    await expect(store.acquireLease(userId, otherProviderAccountId, otherLeaseId, 1_000)).resolves.toBe(true);
    await expect(store.acquireLease(otherUserId, providerAccountId, otherLeaseId, 1_000)).resolves.toBe(true);

    expect([...client.items.keys()].sort()).toEqual([
      `USER#${userId}\u0000SYNC#calendar#${providerAccountId}`,
      `USER#${userId}\u0000SYNC#calendar#${otherProviderAccountId}`,
      `USER#${otherUserId}\u0000SYNC#calendar#${providerAccountId}`,
    ]);
    await expect(store.acquireLease(userId, providerAccountId, 'not-a-uuid', 1_000)).rejects.toThrow(
      'Invalid sync lease ID',
    );
    await expect(store.releaseLease(userId, providerAccountId, 'not-a-uuid')).rejects.toThrow('Invalid sync lease ID');
  });
});
