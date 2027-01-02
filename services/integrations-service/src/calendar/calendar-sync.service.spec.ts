import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RequestContext } from '@second-memory/shared-types';
import { randomUUID } from 'node:crypto';
import type { ConnectionRecord } from '../connections/connection-record';
import { toInstant } from '../connections/connection-record';
import type { ConnectionsStore } from '../connections/connections-store';
import {
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  GMAIL_READONLY_SCOPE,
} from '../connections/google-oauth.client';
import { ConnectionNeedsReauthError, type GoogleTokenService } from '../connections/google-token.service';
import type { InternalMemoryClient } from '../memory/internal-memory.client';
import { MemoryNotFoundError } from '../memory/internal-memory.client';
import {
  CalendarApiError,
  type CalendarClient,
  type GoogleCalendar,
  type GoogleCalendarEvent,
} from './calendar.client';
import { formatCalendarEvent } from './calendar-event';
import { CalendarGoogleAccessService } from './calendar-google-access.service';
import type {
  CalendarSelectionInput,
  CalendarSelectionStateRecord,
  CalendarSelectionStore,
  SelectedCalendarRecord,
} from './calendar-selection-store';
import { CalendarSyncService } from './calendar-sync.service';
import type { CalendarEventMappingRecord, CalendarSyncStore } from './calendar-sync-store';

const alice: RequestContext = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};
const bob: RequestContext = {
  userId: '00000000-0000-4000-8000-000000000003',
  tenantId: '00000000-0000-4000-8000-000000000004',
};
const connectionId = '00000000-0000-4000-8000-000000000005';
const providerAccountId = '123456789012345678901';
const updatedAt = '2026-12-27T01:02:03.123000Z';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const baseNow = Date.now();

const primary: GoogleCalendar = {
  id: 'alice@example.com',
  summary: 'alice@example.com',
  timeZone: 'UTC',
  primary: true,
};
const work: GoogleCalendar = {
  id: 'work@group.calendar.google.com',
  summary: 'Work',
  timeZone: 'UTC',
  primary: false,
};

function connectionRecord(overrides: Partial<ConnectionRecord> = {}): ConnectionRecord {
  return {
    connectionId,
    userId: alice.userId,
    provider: 'google',
    providerAccountId,
    email: 'alice@example.com',
    scopes: [
      'openid',
      'email',
      GMAIL_READONLY_SCOPE,
      GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
      GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
    ],
    refreshTokenCiphertext: 'Y2lwaGVydGV4dA==',
    refreshTokenKeyId: 'key:test',
    status: 'active',
    linkedAt: '2026-12-01T00:00:00.000000Z',
    updatedAt: '2026-12-01T00:00:00.000000Z',
    ...overrides,
  };
}

function selectedRecord(calendar: GoogleCalendar): SelectedCalendarRecord {
  return {
    userId: alice.userId,
    providerAccountId,
    calendarId: calendar.id,
    summary: calendar.summary,
    timeZone: calendar.timeZone,
    primary: calendar.primary,
    updatedAt,
  };
}

function timedEvent(
  id: string,
  summary: string,
  startOffsetMs: number,
  durationMs = HOUR_MS,
  overrides: Partial<GoogleCalendarEvent> = {},
): GoogleCalendarEvent {
  const startMs = baseNow + startOffsetMs;
  return {
    id,
    status: 'confirmed',
    summary,
    start: { dateTime: new Date(startMs).toISOString(), timeZone: 'UTC' },
    end: { dateTime: new Date(startMs + durationMs).toISOString(), timeZone: 'UTC' },
    htmlLink: `https://calendar.google.com/event?eid=${id}`,
    ...overrides,
  };
}

function mappingFor(
  calendar: GoogleCalendar,
  event: GoogleCalendarEvent,
  overrides: Partial<CalendarEventMappingRecord> = {},
): CalendarEventMappingRecord {
  const formatted = formatCalendarEvent(event, { calendarTimeZone: calendar.timeZone });
  if (!formatted) throw new Error('Test event did not format');
  return {
    userId: alice.userId,
    providerAccountId,
    calendarId: calendar.id,
    eventKey: formatted.eventKey,
    memoryId: randomUUID(),
    contentHash: formatted.contentHash,
    startAt: toInstant(new Date(formatted.occurredAt)),
    endAt: toInstant(new Date(formatted.endAt)),
    status: 'synced',
    title: formatted.title,
    sourceUrl: formatted.sourceUrl,
    updatedAt,
    ...overrides,
  };
}

class MemorySelectionStore {
  constructor(
    public initialized: boolean,
    public selected: SelectedCalendarRecord[],
  ) {}

  async getSelectionState(
    userId: string,
    providerAccountId: string,
  ): Promise<CalendarSelectionStateRecord | undefined> {
    if (!this.initialized) return undefined;
    return { userId, providerAccountId, selectionInitialized: true, updatedAt };
  }

  async initializeSelection(
    userId: string,
    providerAccountId: string,
    primaryCalendar: CalendarSelectionInput,
    now: Date,
  ): Promise<boolean> {
    if (this.initialized) return false;
    this.initialized = true;
    this.selected = [{ userId, providerAccountId, ...primaryCalendar, updatedAt: toInstant(now) }];
    return true;
  }

  async replaceSelection(
    userId: string,
    providerAccountId: string,
    calendars: CalendarSelectionInput[],
    now: Date,
  ): Promise<void> {
    this.initialized = true;
    this.selected = calendars.map((calendar) => ({
      userId,
      providerAccountId,
      ...calendar,
      updatedAt: toInstant(now),
    }));
  }

  async listSelectedCalendars(): Promise<SelectedCalendarRecord[]> {
    return [...this.selected].sort(
      (left, right) => Number(right.primary) - Number(left.primary) || left.calendarId.localeCompare(right.calendarId),
    );
  }
}

class MemorySyncStore {
  readonly mappings = new Map<string, CalendarEventMappingRecord>();
  leaseId: string | undefined;

  private key(userId: string, providerAccountId: string, calendarId: string, eventKey: string): string {
    return JSON.stringify([userId, providerAccountId, calendarId, eventKey]);
  }

  async getEventMapping(
    userId: string,
    providerAccountId: string,
    calendarId: string,
    eventKey: string,
  ): Promise<CalendarEventMappingRecord | undefined> {
    return this.mappings.get(this.key(userId, providerAccountId, calendarId, eventKey));
  }

  async listEventMappings(
    userId: string,
    providerAccountId: string,
    calendarId: string,
  ): Promise<CalendarEventMappingRecord[]> {
    return [...this.mappings.values()].filter(
      (mapping) =>
        mapping.userId === userId &&
        mapping.providerAccountId === providerAccountId &&
        mapping.calendarId === calendarId,
    );
  }

  async saveEventMapping(record: CalendarEventMappingRecord): Promise<void> {
    this.mappings.set(this.key(record.userId, record.providerAccountId, record.calendarId, record.eventKey), {
      ...record,
    });
  }

  async deleteEventMapping(
    userId: string,
    providerAccountId: string,
    calendarId: string,
    eventKey: string,
  ): Promise<void> {
    this.mappings.delete(this.key(userId, providerAccountId, calendarId, eventKey));
  }

  async acquireLease(_userId: string, _providerAccountId: string, leaseId: string): Promise<boolean> {
    if (this.leaseId) return false;
    this.leaseId = leaseId;
    return true;
  }

  async releaseLease(_userId: string, _providerAccountId: string, leaseId: string): Promise<void> {
    if (this.leaseId === leaseId) this.leaseId = undefined;
  }
}

function fixture(
  options: {
    initialized?: boolean;
    selected?: SelectedCalendarRecord[];
    pastDays?: number;
    futureDays?: number;
    batchLimit?: number;
    connection?: ConnectionRecord;
  } = {},
) {
  const connections = { findById: jest.fn().mockResolvedValue(options.connection ?? connectionRecord()) };
  const googleTokens = { getAccessToken: jest.fn().mockResolvedValue('access-token') };
  const googleAccess = new CalendarGoogleAccessService(
    connections as unknown as ConnectionsStore,
    googleTokens as unknown as GoogleTokenService,
  );
  const calendarClient = {
    listOwnedCalendars: jest.fn().mockResolvedValue([primary, work]),
    listEvents: jest.fn().mockResolvedValue({ events: [] }),
  };
  const selectionStore = new MemorySelectionStore(options.initialized ?? false, options.selected ?? []);
  const syncStore = new MemorySyncStore();
  const memory = {
    createMemory: jest.fn().mockImplementation(async () => ({
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    })),
    updateMemory: jest
      .fn()
      .mockImplementation(async (_context: RequestContext, memoryId: string) => ({ id: memoryId })),
    deleteMemory: jest.fn().mockResolvedValue(undefined),
  };
  const config = new ConfigService({
    calendarSync: {
      pastDays: options.pastDays ?? 90,
      futureDays: options.futureDays ?? 180,
      batchLimit: options.batchLimit ?? 25,
    },
  });
  const service = new CalendarSyncService(
    config,
    googleAccess,
    calendarClient as unknown as CalendarClient,
    selectionStore as unknown as CalendarSelectionStore,
    syncStore as unknown as CalendarSyncStore,
    memory as unknown as InternalMemoryClient,
  );
  return { service, connections, googleTokens, calendarClient, selectionStore, syncStore, memory };
}

describe('CalendarSyncService', () => {
  it('seeds the primary calendar on first sync, creates memories with source links, and releases the lease', async () => {
    const { service, calendarClient, selectionStore, syncStore, memory } = fixture();
    const first = timedEvent('event-1', 'Project review', 1 * DAY_MS);
    const second = timedEvent('event-2', 'Team lunch', 2 * DAY_MS);
    calendarClient.listEvents.mockResolvedValueOnce({ events: [second, first] });
    memory.createMemory
      .mockResolvedValueOnce({ id: 'memory-1', createdAt: '2026-12-27T00:00:00.000Z' })
      .mockResolvedValueOnce({ id: 'memory-2', createdAt: '2026-12-27T00:00:00.000Z' });

    const result = await service.sync(alice, connectionId);

    expect(calendarClient.listOwnedCalendars).toHaveBeenCalledWith('access-token');
    expect(selectionStore.initialized).toBe(true);
    expect(selectionStore.selected).toEqual([
      expect.objectContaining({ calendarId: primary.id, summary: primary.summary, primary: true }),
    ]);
    expect(calendarClient.listEvents).toHaveBeenCalledTimes(1);
    const listOptions = calendarClient.listEvents.mock.calls[0]?.[2] as { timeMin: string; timeMax: string };
    expect(Date.parse(listOptions.timeMax) - Date.parse(listOptions.timeMin)).toBe((90 + 180) * DAY_MS);

    expect(memory.createMemory).toHaveBeenCalledTimes(2);
    const firstRequest = memory.createMemory.mock.calls[0]?.[1] as {
      entryType: string;
      occurredAt: string;
      sourceReferences: string[];
      idempotencyKey: string;
    };
    expect(firstRequest.entryType).toBe('calendar_event');
    expect(firstRequest.occurredAt).toBe(first.start?.dateTime);
    expect(firstRequest.sourceReferences).toEqual([first.htmlLink]);
    expect(firstRequest.idempotencyKey).toMatch(/^calendar:[0-9a-f]{64}$/);

    expect(result).toEqual({
      connectionId,
      calendars: [
        {
          calendarId: primary.id,
          summary: primary.summary,
          status: 'completed',
          created: 2,
          updated: 0,
          removed: 0,
          unchanged: 0,
          remaining: 0,
          captured: [
            {
              memoryId: 'memory-1',
              title: 'Project review',
              startAt: first.start?.dateTime,
              preview: expect.stringContaining('Project review'),
              sourceUrl: first.htmlLink,
            },
            {
              memoryId: 'memory-2',
              title: 'Team lunch',
              startAt: second.start?.dateTime,
              preview: expect.stringContaining('Team lunch'),
              sourceUrl: second.htmlLink,
            },
          ],
        },
      ],
    });
    expect(syncStore.mappings.size).toBe(2);
    expect([...syncStore.mappings.values()].map((mapping) => mapping.status)).toEqual(['synced', 'synced']);
    expect(syncStore.leaseId).toBeUndefined();
  });

  it('does not duplicate or re-embed unchanged events on a repeated sync', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
    });
    const events = [
      timedEvent('event-1', 'Project review', 1 * DAY_MS),
      timedEvent('event-2', 'Team lunch', 2 * DAY_MS),
    ];
    calendarClient.listEvents.mockResolvedValue({ events });

    const first = await service.sync(alice, connectionId);
    const second = await service.sync(alice, connectionId);

    expect(first.calendars[0]).toMatchObject({ created: 2, updated: 0, removed: 0, unchanged: 0 });
    expect(second.calendars[0]).toMatchObject({
      status: 'completed',
      created: 0,
      updated: 0,
      removed: 0,
      unchanged: 2,
      remaining: 0,
      captured: [],
    });
    expect(memory.createMemory).toHaveBeenCalledTimes(2);
    expect(memory.updateMemory).not.toHaveBeenCalled();
    expect(memory.deleteMemory).not.toHaveBeenCalled();
    expect(syncStore.mappings.size).toBe(2);
  });

  it('creates, updates, removes, and keeps aged-out mappings while leaving unchanged events alone', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
    });
    const unchanged = timedEvent('unchanged', 'Unchanged event', 1 * DAY_MS);
    const changedBefore = timedEvent('changed', 'Old title', 2 * DAY_MS);
    const changedAfter = timedEvent('changed', 'New title', 2 * DAY_MS);
    const removed = timedEvent('removed', 'Removed event', 3 * DAY_MS);
    const agedOut = timedEvent('aged', 'Aged event', -200 * DAY_MS);
    const added = timedEvent('added', 'Brand new event', 4 * DAY_MS);

    const unchangedMapping = mappingFor(primary, unchanged, { memoryId: 'memory-unchanged' });
    const changedMapping = mappingFor(primary, changedBefore, { memoryId: 'memory-changed' });
    const removedMapping = mappingFor(primary, removed, { memoryId: 'memory-removed' });
    const agedMapping = mappingFor(primary, agedOut, { memoryId: 'memory-aged' });
    for (const mapping of [unchangedMapping, changedMapping, removedMapping, agedMapping]) {
      await syncStore.saveEventMapping(mapping);
    }
    calendarClient.listEvents.mockResolvedValue({ events: [added, unchanged, changedAfter] });
    memory.createMemory.mockResolvedValueOnce({ id: 'memory-added', createdAt: '2026-12-27T00:00:00.000Z' });

    const result = await service.sync(alice, connectionId);

    expect(result.calendars[0]).toMatchObject({
      status: 'completed',
      created: 1,
      updated: 1,
      removed: 1,
      unchanged: 1,
      remaining: 0,
    });
    expect(result.calendars[0]?.captured).toEqual([
      expect.objectContaining({ memoryId: 'memory-added', title: 'Brand new event' }),
    ]);
    expect(memory.updateMemory).toHaveBeenCalledTimes(1);
    expect(memory.updateMemory).toHaveBeenCalledWith(
      alice,
      'memory-changed',
      expect.objectContaining({ content: expect.stringContaining('New title') }),
    );
    expect(memory.deleteMemory).toHaveBeenCalledTimes(1);
    expect(memory.deleteMemory).toHaveBeenCalledWith(alice, 'memory-removed');
    expect(memory.createMemory).toHaveBeenCalledTimes(1);

    const mappings = await syncStore.listEventMappings(alice.userId, providerAccountId, primary.id);
    const byKey = new Map(mappings.map((mapping) => [mapping.eventKey, mapping]));
    expect(byKey.get(unchangedMapping.eventKey)?.memoryId).toBe('memory-unchanged');
    expect(byKey.get(changedMapping.eventKey)).toMatchObject({ memoryId: 'memory-changed', status: 'synced' });
    expect(byKey.get(changedMapping.eventKey)?.contentHash).not.toBe(changedMapping.contentHash);
    expect(byKey.has(removedMapping.eventKey)).toBe(false);
    expect(byKey.get(agedMapping.eventKey)).toEqual(agedMapping);
    expect(byKey.get(mappingFor(primary, added).eventKey)?.memoryId).toBe('memory-added');
  });

  it('processes a bounded batch and resumes remaining work on the next sync', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
      batchLimit: 1,
    });
    const firstEvent = timedEvent('event-1', 'First event', 1 * DAY_MS);
    const secondEvent = timedEvent('event-2', 'Second event', 2 * DAY_MS);
    calendarClient.listEvents.mockResolvedValue({ events: [firstEvent, secondEvent] });
    memory.createMemory
      .mockResolvedValueOnce({ id: 'memory-1', createdAt: '2026-12-27T00:00:00.000Z' })
      .mockResolvedValueOnce({ id: 'memory-2', createdAt: '2026-12-27T00:00:00.000Z' });

    const first = await service.sync(alice, connectionId);
    expect(first.calendars[0]).toMatchObject({ status: 'remaining', created: 1, remaining: 1 });
    expect(syncStore.mappings.size).toBe(1);

    const second = await service.sync(alice, connectionId);
    expect(second.calendars[0]).toMatchObject({
      status: 'completed',
      created: 1,
      updated: 0,
      removed: 0,
      unchanged: 1,
      remaining: 0,
    });
    expect(syncStore.mappings.size).toBe(2);
    expect(memory.createMemory).toHaveBeenCalledTimes(2);
    expect(memory.updateMemory).not.toHaveBeenCalled();
    expect(memory.deleteMemory).not.toHaveBeenCalled();
    expect(syncStore.leaseId).toBeUndefined();
  });

  it('suppresses a mapping when the user deleted its memory and never recreates it', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
    });
    const before = timedEvent('event-1', 'Old title', 1 * DAY_MS);
    const after = timedEvent('event-1', 'New title', 1 * DAY_MS);
    const previous = mappingFor(primary, before, { memoryId: 'memory-deleted' });
    await syncStore.saveEventMapping(previous);
    calendarClient.listEvents.mockResolvedValue({ events: [after] });
    memory.updateMemory.mockRejectedValueOnce(new MemoryNotFoundError());

    const first = await service.sync(alice, connectionId);

    expect(first.calendars[0]).toMatchObject({
      status: 'completed',
      created: 0,
      updated: 0,
      removed: 0,
      unchanged: 0,
      remaining: 0,
    });
    expect(memory.updateMemory).toHaveBeenCalledWith(alice, 'memory-deleted', expect.any(Object));
    const suppressed = await syncStore.getEventMapping(alice.userId, providerAccountId, primary.id, previous.eventKey);
    expect(suppressed).toMatchObject({ memoryId: 'memory-deleted', status: 'suppressed' });

    memory.updateMemory.mockClear();
    memory.createMemory.mockClear();
    memory.deleteMemory.mockClear();
    const second = await service.sync(alice, connectionId);

    expect(second.calendars[0]).toMatchObject({ created: 0, updated: 0, removed: 0, unchanged: 0, remaining: 0 });
    expect(memory.createMemory).not.toHaveBeenCalled();
    expect(memory.updateMemory).not.toHaveBeenCalled();
    expect(memory.deleteMemory).not.toHaveBeenCalled();

    calendarClient.listEvents.mockResolvedValue({ events: [] });
    const third = await service.sync(alice, connectionId);
    expect(third.calendars[0]).toMatchObject({ status: 'completed', removed: 1, remaining: 0 });
    expect(memory.deleteMemory).not.toHaveBeenCalled();
    expect(await syncStore.listEventMappings(alice.userId, providerAccountId, primary.id)).toEqual([]);
  });

  it('treats a 404 while deleting a removed event memory as already deleted', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
    });
    const removed = timedEvent('removed', 'Removed event', 1 * DAY_MS);
    const mapping = mappingFor(primary, removed, { memoryId: 'memory-gone' });
    await syncStore.saveEventMapping(mapping);
    calendarClient.listEvents.mockResolvedValue({ events: [] });
    memory.deleteMemory.mockRejectedValueOnce(new MemoryNotFoundError());

    const result = await service.sync(alice, connectionId);

    expect(result.calendars[0]).toMatchObject({ status: 'completed', removed: 1, remaining: 0 });
    expect(memory.deleteMemory).toHaveBeenCalledWith(alice, 'memory-gone');
    expect(await syncStore.listEventMappings(alice.userId, providerAccountId, primary.id)).toEqual([]);
  });

  it('stops on a transient Memory failure, reports remaining work, and retries with the same idempotency key', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
      batchLimit: 5,
    });
    const firstEvent = timedEvent('event-1', 'First event', 1 * DAY_MS);
    const secondEvent = timedEvent('event-2', 'Second event', 2 * DAY_MS);
    calendarClient.listEvents.mockResolvedValue({ events: [firstEvent, secondEvent] });
    memory.createMemory
      .mockResolvedValueOnce({ id: 'memory-1', createdAt: '2026-12-27T00:00:00.000Z' })
      .mockRejectedValueOnce(new ServiceUnavailableException('Memory service unavailable'));

    const first = await service.sync(alice, connectionId);

    expect(first.calendars[0]).toMatchObject({
      status: 'failed',
      created: 1,
      remaining: 1,
      captured: [expect.objectContaining({ memoryId: 'memory-1' })],
    });
    expect(syncStore.mappings.size).toBe(1);
    expect(syncStore.leaseId).toBeUndefined();
    const firstKey = (memory.createMemory.mock.calls[0]?.[1] as { idempotencyKey: string }).idempotencyKey;
    const failedKey = (memory.createMemory.mock.calls[1]?.[1] as { idempotencyKey: string }).idempotencyKey;
    expect(failedKey).not.toBe(firstKey);

    memory.createMemory.mockResolvedValueOnce({ id: 'memory-2', createdAt: '2026-12-27T00:00:00.000Z' });
    const second = await service.sync(alice, connectionId);

    expect(second.calendars[0]).toMatchObject({
      status: 'completed',
      created: 1,
      updated: 0,
      removed: 0,
      unchanged: 1,
      remaining: 0,
    });
    expect(syncStore.mappings.size).toBe(2);
    expect((memory.createMemory.mock.calls[2]?.[1] as { idempotencyKey: string }).idempotencyKey).toBe(failedKey);
  });

  it('reports one failed calendar while other selected calendars continue', async () => {
    const { service, calendarClient, memory } = fixture({
      initialized: true,
      selected: [selectedRecord(primary), selectedRecord(work)],
    });
    const workEvent = timedEvent('work-event', 'Work event', 1 * DAY_MS);
    calendarClient.listEvents.mockImplementation(async (_token: string, calendarId: string) => {
      if (calendarId === primary.id) throw new CalendarApiError('Calendar down', 503);
      return { events: [workEvent] };
    });
    memory.createMemory.mockResolvedValueOnce({ id: 'memory-work', createdAt: '2026-12-27T00:00:00.000Z' });

    const result = await service.sync(alice, connectionId);

    expect(result.calendars).toEqual([
      expect.objectContaining({
        calendarId: primary.id,
        status: 'failed',
        created: 0,
        remaining: 0,
        captured: [],
      }),
      expect.objectContaining({
        calendarId: work.id,
        status: 'completed',
        created: 1,
        remaining: 0,
        captured: [expect.objectContaining({ memoryId: 'memory-work' })],
      }),
    ]);
    expect(memory.createMemory).toHaveBeenCalledTimes(1);
  });

  it('returns no calendar results for an initialized empty selection', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({ initialized: true, selected: [] });

    await expect(service.sync(alice, connectionId)).resolves.toEqual({ connectionId, calendars: [] });

    expect(calendarClient.listOwnedCalendars).not.toHaveBeenCalled();
    expect(calendarClient.listEvents).not.toHaveBeenCalled();
    expect(memory.createMemory).not.toHaveBeenCalled();
    expect(syncStore.leaseId).toBeUndefined();
  });

  it('rejects overlapping syncs for the same Google account', async () => {
    const { service, calendarClient, memory, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
    });
    await syncStore.acquireLease(alice.userId, providerAccountId, randomUUID());

    await expect(service.sync(alice, connectionId)).rejects.toMatchObject({
      response: { code: 'SYNC_IN_PROGRESS' },
    });
    expect(calendarClient.listEvents).not.toHaveBeenCalled();
    expect(memory.createMemory).not.toHaveBeenCalled();
    expect(syncStore.leaseId).toBeDefined();
  });

  it('rejects unknown, unauthorized, or revoked connections before running sync', async () => {
    const missing = fixture();
    missing.connections.findById.mockResolvedValue(undefined);
    await expect(missing.service.sync(alice, connectionId)).rejects.toBeInstanceOf(NotFoundException);

    const inactive = fixture({ connection: connectionRecord({ status: 'needs_reauth' }) });
    await expect(inactive.service.sync(alice, connectionId)).rejects.toMatchObject({
      response: { code: 'NEEDS_REAUTH' },
    });
    expect(inactive.calendarClient.listEvents).not.toHaveBeenCalled();

    const underScoped = fixture({
      connection: connectionRecord({ scopes: ['openid', 'email', GMAIL_READONLY_SCOPE] }),
    });
    await expect(underScoped.service.sync(alice, connectionId)).rejects.toMatchObject({
      response: { code: 'INTEGRATION_NOT_CONNECTED' },
    });
    expect(underScoped.syncStore.leaseId).toBeUndefined();

    const revoked = fixture();
    revoked.googleTokens.getAccessToken.mockRejectedValueOnce(new ConnectionNeedsReauthError());
    await expect(revoked.service.sync(alice, connectionId)).rejects.toMatchObject({
      response: { code: 'NEEDS_REAUTH' },
    });
    expect(revoked.syncStore.leaseId).toBeUndefined();

    const unavailable = fixture();
    unavailable.googleTokens.getAccessToken.mockRejectedValueOnce(new Error('Google down'));
    await expect(unavailable.service.sync(alice, connectionId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(unavailable.syncStore.leaseId).toBeUndefined();
  });

  it('keeps users separate when the same Google account is linked by two users', async () => {
    const { service, connections, calendarClient, selectionStore, syncStore } = fixture({
      initialized: true,
      selected: [selectedRecord(primary)],
    });
    connections.findById.mockImplementation(async (userId: string, id: string) =>
      userId === alice.userId && id === connectionId ? connectionRecord() : undefined,
    );
    calendarClient.listEvents.mockResolvedValue({ events: [timedEvent('event-1', 'Shared account event', DAY_MS)] });

    await expect(service.sync(alice, connectionId)).resolves.toMatchObject({ calendars: [{ created: 1 }] });
    await expect(service.sync(bob, connectionId)).rejects.toBeInstanceOf(NotFoundException);
    expect(selectionStore.selected).toHaveLength(1);
    expect(syncStore.mappings.size).toBe(1);
  });

  it('validates Calendar sync configuration', () => {
    expect(() => fixture({ pastDays: -1 })).toThrow('CALENDAR_SYNC_PAST_DAYS must be a non-negative integer');
    expect(() => fixture({ futureDays: -1 })).toThrow('CALENDAR_SYNC_FUTURE_DAYS must be a non-negative integer');
    expect(() => fixture({ batchLimit: 0 })).toThrow('CALENDAR_SYNC_BATCH_LIMIT must be a positive integer');
  });
});
