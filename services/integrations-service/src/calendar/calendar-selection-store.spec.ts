import {
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  type AttributeValue,
  type TransactWriteItem,
} from '@aws-sdk/client-dynamodb';
import { CalendarSelectionStore, calendarKeyFor, type CalendarSelectionInput } from './calendar-selection-store';

type Item = Record<string, AttributeValue>;

const userId = '00000000-0000-4000-8000-000000000001';
const otherUserId = '00000000-0000-4000-8000-000000000002';
const providerAccountId = '123456789012345678901';
const otherProviderAccountId = '999999999999999999999';

const primary: CalendarSelectionInput = {
  calendarId: 'alice@example.com',
  summary: 'alice@example.com',
  timeZone: 'Europe/Berlin',
  primary: true,
};
const work: CalendarSelectionInput = {
  calendarId: 'work@group.calendar.google.com',
  summary: 'Work',
  timeZone: 'America/New_York',
  primary: false,
};
const sideProject: CalendarSelectionInput = {
  calendarId: 'projects@group.calendar.google.com',
  summary: 'Projects',
  timeZone: 'UTC',
  primary: false,
};

const date1 = new Date('2026-12-27T01:02:03.123Z');
const date2 = new Date('2026-12-28T02:03:04.456Z');
const date3 = new Date('2026-12-29T03:04:05.789Z');
const date4 = new Date('2026-12-30T04:05:06.012Z');
const date5 = new Date('2026-12-31T05:06:07.345Z');

const keyOf = (item: Item) => `${item.pk?.S ?? ''}\u0000${item.sk?.S ?? ''}`;

class MemoryDynamoClient {
  readonly items = new Map<string, Item>();

  private conditionHolds(item: Item | undefined, expression: string): boolean {
    switch (expression) {
      case 'attribute_not_exists(pk)':
        return !item;
      default:
        throw new Error(`Unsupported condition: ${expression}`);
    }
  }

  private write(write: TransactWriteItem): void {
    if (write.Put?.Item) {
      const existing = this.items.get(keyOf(write.Put.Item));
      if (write.Put.ConditionExpression && !this.conditionHolds(existing, write.Put.ConditionExpression)) {
        throw new Error('Put condition failed');
      }
      this.items.set(keyOf(write.Put.Item), structuredClone(write.Put.Item));
      return;
    }
    if (write.Delete?.Key) {
      this.items.delete(keyOf(write.Delete.Key));
    }
  }

  readonly send = jest.fn(async (command: unknown) => {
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
    throw new Error(`Unsupported command: ${String(command)}`);
  });
}

function fixture() {
  const client = new MemoryDynamoClient();
  const store = new CalendarSelectionStore(client as unknown as DynamoDBClient, 'integration-data');
  return { client, store };
}

describe('CalendarSelectionStore', () => {
  it('seeds the primary calendar once when selection was never initialized', async () => {
    const { client, store } = fixture();

    await expect(store.getSelectionState(userId, providerAccountId)).resolves.toBeUndefined();
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([]);

    await expect(store.initializeSelection(userId, providerAccountId, primary, date1)).resolves.toBe(true);
    await expect(store.getSelectionState(userId, providerAccountId)).resolves.toEqual({
      userId,
      providerAccountId,
      selectionInitialized: true,
      updatedAt: '2026-12-27T01:02:03.123000Z',
    });
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([
      {
        userId,
        providerAccountId,
        ...primary,
        updatedAt: '2026-12-27T01:02:03.123000Z',
      },
    ]);
    expect([...client.items.keys()].sort()).toEqual([
      `USER#${userId}\u0000CAL#${providerAccountId}#${calendarKeyFor(primary.calendarId)}`,
      `USER#${userId}\u0000CALSTATE#${providerAccountId}`,
    ]);

    await expect(store.initializeSelection(userId, providerAccountId, work, date2)).resolves.toBe(false);
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([
      {
        userId,
        providerAccountId,
        ...primary,
        updatedAt: '2026-12-27T01:02:03.123000Z',
      },
    ]);
  });

  it('replaces selections, removes deselected calendars, and keeps an empty selection initialized', async () => {
    const { client, store } = fixture();
    await store.initializeSelection(userId, providerAccountId, primary, date1);

    await store.replaceSelection(userId, providerAccountId, [primary, work], date2);
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([
      { userId, providerAccountId, ...primary, updatedAt: '2026-12-28T02:03:04.456000Z' },
      { userId, providerAccountId, ...work, updatedAt: '2026-12-28T02:03:04.456000Z' },
    ]);
    await expect(store.getSelectionState(userId, providerAccountId)).resolves.toMatchObject({
      selectionInitialized: true,
      updatedAt: '2026-12-28T02:03:04.456000Z',
    });

    await store.replaceSelection(userId, providerAccountId, [work], date3);
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([
      { userId, providerAccountId, ...work, updatedAt: '2026-12-29T03:04:05.789000Z' },
    ]);
    expect(client.items.has(`USER#${userId}\u0000CAL#${providerAccountId}#${calendarKeyFor(primary.calendarId)}`)).toBe(
      false,
    );

    await store.replaceSelection(userId, providerAccountId, [], date4);
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([]);
    await expect(store.getSelectionState(userId, providerAccountId)).resolves.toEqual({
      userId,
      providerAccountId,
      selectionInitialized: true,
      updatedAt: '2026-12-30T04:05:06.012000Z',
    });
    expect([...client.items.keys()]).toEqual([`USER#${userId}\u0000CALSTATE#${providerAccountId}`]);

    await expect(store.initializeSelection(userId, providerAccountId, primary, date5)).resolves.toBe(false);
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([]);
    await expect(store.getSelectionState(userId, providerAccountId)).resolves.toMatchObject({
      updatedAt: '2026-12-30T04:05:06.012000Z',
    });
  });

  it('clears selected calendars and selection state for one account only', async () => {
    const { client, store } = fixture();
    await store.replaceSelection(userId, providerAccountId, [primary, work], date1);
    await store.initializeSelection(userId, otherProviderAccountId, sideProject, date1);

    await store.clearSelection(userId, providerAccountId);

    await expect(store.getSelectionState(userId, providerAccountId)).resolves.toBeUndefined();
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([]);
    await expect(store.listSelectedCalendars(userId, otherProviderAccountId)).resolves.toEqual([
      { userId, providerAccountId: otherProviderAccountId, ...sideProject, updatedAt: '2026-12-27T01:02:03.123000Z' },
    ]);
    expect([...client.items.keys()].sort()).toEqual(
      [
        `USER#${userId}\u0000CAL#${otherProviderAccountId}#${calendarKeyFor(sideProject.calendarId)}`,
        `USER#${userId}\u0000CALSTATE#${otherProviderAccountId}`,
      ].sort(),
    );

    await expect(store.clearSelection(userId, providerAccountId)).resolves.toBeUndefined();
  });

  it('keeps selections separate per user and per Google account', async () => {
    const { store } = fixture();
    await store.initializeSelection(userId, providerAccountId, primary, date1);
    await store.initializeSelection(userId, otherProviderAccountId, work, date1);
    await store.initializeSelection(otherUserId, providerAccountId, sideProject, date1);

    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([
      { userId, providerAccountId, ...primary, updatedAt: '2026-12-27T01:02:03.123000Z' },
    ]);
    await expect(store.listSelectedCalendars(userId, otherProviderAccountId)).resolves.toEqual([
      { userId, providerAccountId: otherProviderAccountId, ...work, updatedAt: '2026-12-27T01:02:03.123000Z' },
    ]);
    await expect(store.listSelectedCalendars(otherUserId, providerAccountId)).resolves.toEqual([
      { userId: otherUserId, providerAccountId, ...sideProject, updatedAt: '2026-12-27T01:02:03.123000Z' },
    ]);

    await store.replaceSelection(userId, providerAccountId, [], date2);
    await expect(store.listSelectedCalendars(userId, providerAccountId)).resolves.toEqual([]);
    await expect(store.listSelectedCalendars(userId, otherProviderAccountId)).resolves.toHaveLength(1);
    await expect(store.listSelectedCalendars(otherUserId, providerAccountId)).resolves.toHaveLength(1);
  });

  it('returns no stored selection for invalid read keys without querying DynamoDB', async () => {
    const { client, store } = fixture();

    await expect(store.getSelectionState('not-a-uuid', providerAccountId)).resolves.toBeUndefined();
    await expect(store.getSelectionState(userId, 'bad account')).resolves.toBeUndefined();
    await expect(store.listSelectedCalendars('not-a-uuid', providerAccountId)).resolves.toEqual([]);
    await expect(store.listSelectedCalendars(userId, 'bad account')).resolves.toEqual([]);
    expect(client.send).not.toHaveBeenCalled();
  });

  it('rejects invalid writes and malformed stored calendar records', async () => {
    const { client, store } = fixture();

    await expect(store.initializeSelection('not-a-uuid', providerAccountId, primary, date1)).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
    await expect(
      store.replaceSelection(userId, providerAccountId, [{ ...primary, calendarId: '' }], date1),
    ).rejects.toThrow('Invalid DynamoDB integration item');

    await store.initializeSelection(userId, providerAccountId, primary, date1);
    const selected = [...client.items.values()].find((item) => item.sk?.S?.startsWith(`CAL#${providerAccountId}#`));
    expect(selected).toBeDefined();
    selected!.calendarId = { S: 'tampered@example.com' };
    await expect(store.listSelectedCalendars(userId, providerAccountId)).rejects.toThrow(
      'Invalid DynamoDB integration item',
    );
  });
});
