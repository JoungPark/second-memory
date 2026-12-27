import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CalendarSyncCalendarResult,
  CalendarSyncResponse,
  CapturedCalendarMemory,
  RequestContext,
} from '@second-memory/shared-types';
import { createHash, randomUUID } from 'node:crypto';
import type { ConnectionRecord } from '../connections/connection-record';
import { toInstant } from '../connections/connection-record';
import { InternalMemoryClient, MemoryNotFoundError, MemoryWriteRejectedError } from '../memory/internal-memory.client';
import { CalendarApiError, CalendarClient, type GoogleCalendar, type GoogleCalendarEvent } from './calendar.client';
import { formatCalendarEvent, type CalendarEventMemory } from './calendar-event';
import { CalendarGoogleAccessService } from './calendar-google-access.service';
import {
  DynamoCalendarSelectionStore,
  type CalendarSelectionInput,
  type SelectedCalendarRecord,
} from './calendar-selection-store';
import {
  DynamoCalendarSyncStore,
  type CalendarEventMappingRecord,
  type CalendarEventMappingStatus,
} from './calendar-sync-store';

const DAY_MS = 24 * 60 * 60 * 1000;
const PREVIEW_LENGTH = 200;

type CalendarWorkItem =
  | { type: 'create'; calendar: SelectedCalendarRecord; event: CalendarEventMemory }
  | {
      type: 'update';
      calendar: SelectedCalendarRecord;
      event: CalendarEventMemory;
      mapping: CalendarEventMappingRecord;
    }
  | { type: 'remove'; calendar: SelectedCalendarRecord; mapping: CalendarEventMappingRecord };

type AppliedOutcome =
  | { kind: 'created'; captured: CapturedCalendarMemory }
  | { kind: 'updated' }
  | { kind: 'removed' }
  | { kind: 'suppressed' };

interface CalendarScan {
  calendar: SelectedCalendarRecord;
  result: CalendarSyncCalendarResult;
  work: CalendarWorkItem[];
  failed: boolean;
}

@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger(CalendarSyncService.name);
  private readonly pastDays: number;
  private readonly futureDays: number;
  private readonly batchLimit: number;

  constructor(
    config: ConfigService,
    private readonly googleAccess: CalendarGoogleAccessService,
    private readonly calendarClient: CalendarClient,
    private readonly selectionStore: DynamoCalendarSelectionStore,
    private readonly syncStore: DynamoCalendarSyncStore,
    private readonly memory: InternalMemoryClient,
  ) {
    this.pastDays = config.get<number>('calendarSync.pastDays', 90);
    this.futureDays = config.get<number>('calendarSync.futureDays', 180);
    this.batchLimit = config.get<number>('calendarSync.batchLimit', 25);
    if (!Number.isSafeInteger(this.pastDays) || this.pastDays < 0) {
      throw new Error('CALENDAR_SYNC_PAST_DAYS must be a non-negative integer');
    }
    if (!Number.isSafeInteger(this.futureDays) || this.futureDays < 0) {
      throw new Error('CALENDAR_SYNC_FUTURE_DAYS must be a non-negative integer');
    }
    if (!Number.isSafeInteger(this.batchLimit) || this.batchLimit < 1) {
      throw new Error('CALENDAR_SYNC_BATCH_LIMIT must be a positive integer');
    }
  }

  async sync(context: RequestContext, connectionId: string): Promise<CalendarSyncResponse> {
    const { connection, accessToken } = await this.googleAccess.authorize(context, connectionId);

    const leaseId = randomUUID();
    const acquired = await this.syncStore.acquireLease(context.userId, connection.providerAccountId, leaseId);
    if (!acquired) {
      throw new ConflictException({
        statusCode: 409,
        code: 'SYNC_IN_PROGRESS',
        message: 'A sync is already in progress',
      });
    }

    try {
      const selected = await this.loadSelectedCalendars(context.userId, connection.providerAccountId, accessToken);
      if (selected.length === 0) return { connectionId, calendars: [] };

      const now = new Date();
      const windowStartMs = now.getTime() - this.pastDays * DAY_MS;
      const windowEndMs = now.getTime() + this.futureDays * DAY_MS;
      const timeMin = new Date(windowStartMs).toISOString();
      const timeMax = new Date(windowEndMs).toISOString();

      const scans: CalendarScan[] = [];
      for (const calendar of selected) {
        scans.push(
          await this.scanCalendar(
            context,
            connection,
            calendar,
            accessToken,
            timeMin,
            timeMax,
            windowStartMs,
            windowEndMs,
          ),
        );
      }

      const results = new Map(scans.map((scan) => [scan.calendar.calendarId, scan.result]));
      const failedCalendars = new Set(scans.filter((scan) => scan.failed).map((scan) => scan.calendar.calendarId));
      let remainingBudget = this.batchLimit;

      for (const scan of scans) {
        for (const item of scan.work) {
          if (remainingBudget === 0) break;
          try {
            const outcome = await this.applyWorkItem(context, connection, item);
            remainingBudget -= 1;
            const result = results.get(item.calendar.calendarId);
            if (!result) throw new Error('Missing calendar sync result');
            result.remaining -= 1;
            if (outcome.kind === 'created') {
              result.created += 1;
              result.captured.push(outcome.captured);
            } else if (outcome.kind === 'updated') {
              result.updated += 1;
            } else if (outcome.kind === 'removed') {
              result.removed += 1;
            }
          } catch (error) {
            if (error instanceof ServiceUnavailableException || error instanceof MemoryWriteRejectedError) {
              failedCalendars.add(item.calendar.calendarId);
              this.logger.warn(
                `Calendar sync memory write failed: ${error instanceof Error ? error.name : 'UnknownError'}`,
              );
              remainingBudget = 0;
              break;
            }
            throw error;
          }
        }
        if (remainingBudget === 0) break;
      }

      for (const scan of scans) {
        const result = scan.result;
        result.status = failedCalendars.has(result.calendarId)
          ? 'failed'
          : result.remaining > 0
            ? 'remaining'
            : 'completed';
      }

      return { connectionId, calendars: scans.map((scan) => scan.result) };
    } finally {
      try {
        await this.syncStore.releaseLease(context.userId, connection.providerAccountId, leaseId);
      } catch (error) {
        this.logger.warn(
          `Failed to release Calendar sync lease: ${error instanceof Error ? error.name : 'UnknownError'}`,
        );
      }
    }
  }

  private async loadSelectedCalendars(
    userId: string,
    providerAccountId: string,
    accessToken: string,
  ): Promise<SelectedCalendarRecord[]> {
    const state = await this.selectionStore.getSelectionState(userId, providerAccountId);
    if (!state) {
      let calendars: GoogleCalendar[];
      try {
        calendars = await this.calendarClient.listOwnedCalendars(accessToken);
      } catch (error) {
        this.logger.warn(`Calendar list failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
        throw new ServiceUnavailableException('Google Calendar unavailable');
      }
      const primary = calendars.find((calendar) => calendar.primary);
      if (primary) {
        await this.selectionStore.initializeSelection(userId, providerAccountId, toSelectionInput(primary), new Date());
      } else {
        await this.selectionStore.replaceSelection(userId, providerAccountId, [], new Date());
      }
    }
    return this.selectionStore.listSelectedCalendars(userId, providerAccountId);
  }

  private async scanCalendar(
    context: RequestContext,
    connection: ConnectionRecord,
    calendar: SelectedCalendarRecord,
    accessToken: string,
    timeMin: string,
    timeMax: string,
    windowStartMs: number,
    windowEndMs: number,
  ): Promise<CalendarScan> {
    const result: CalendarSyncCalendarResult = {
      calendarId: calendar.calendarId,
      summary: calendar.summary,
      status: 'completed',
      created: 0,
      updated: 0,
      removed: 0,
      unchanged: 0,
      remaining: 0,
      captured: [],
    };

    let events: GoogleCalendarEvent[];
    try {
      events = await this.fetchAllEvents(accessToken, calendar.calendarId, timeMin, timeMax);
    } catch (error) {
      this.logger.warn(`Calendar event listing failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
      return { calendar, result: { ...result, status: 'failed' }, work: [], failed: true };
    }

    const active = new Map<string, CalendarEventMemory>();
    for (const event of events) {
      const formatted = formatCalendarEvent(event, { calendarTimeZone: calendar.timeZone });
      if (formatted) active.set(formatted.eventKey, formatted);
    }
    const sortedEvents = [...active.values()].sort(
      (left, right) => left.occurredAt.localeCompare(right.occurredAt) || left.eventKey.localeCompare(right.eventKey),
    );

    const mappings = await this.syncStore.listEventMappings(
      context.userId,
      connection.providerAccountId,
      calendar.calendarId,
    );
    const mappingsByKey = new Map(mappings.map((mapping) => [mapping.eventKey, mapping]));
    const work: CalendarWorkItem[] = [];

    for (const event of sortedEvents) {
      const mapping = mappingsByKey.get(event.eventKey);
      if (!mapping) {
        work.push({ type: 'create', calendar, event });
      } else if (mapping.status === 'suppressed') {
        continue;
      } else if (mapping.contentHash === event.contentHash) {
        result.unchanged += 1;
      } else {
        work.push({ type: 'update', calendar, event, mapping });
      }
    }

    const removed = mappings
      .filter((mapping) => !active.has(mapping.eventKey) && overlapsWindow(mapping, windowStartMs, windowEndMs))
      .sort((left, right) => left.startAt.localeCompare(right.startAt) || left.eventKey.localeCompare(right.eventKey));
    for (const mapping of removed) {
      work.push({ type: 'remove', calendar, mapping });
    }

    result.remaining = work.length;
    return { calendar, result, work, failed: false };
  }

  private async fetchAllEvents(
    accessToken: string,
    calendarId: string,
    timeMin: string,
    timeMax: string,
  ): Promise<GoogleCalendarEvent[]> {
    const events: GoogleCalendarEvent[] = [];
    const seenPageTokens = new Set<string>();
    let pageToken: string | undefined;

    do {
      const page = await this.calendarClient.listEvents(accessToken, calendarId, {
        timeMin,
        timeMax,
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      events.push(...page.events);
      const nextPageToken = page.nextPageToken;
      if (nextPageToken) {
        if (seenPageTokens.has(nextPageToken)) {
          throw new CalendarApiError('Google Calendar API repeated a page token');
        }
        seenPageTokens.add(nextPageToken);
      }
      pageToken = nextPageToken;
    } while (pageToken);

    return events;
  }

  private async applyWorkItem(
    context: RequestContext,
    connection: ConnectionRecord,
    item: CalendarWorkItem,
  ): Promise<AppliedOutcome> {
    if (item.type === 'create') {
      const created = await this.memory.createMemory(context, {
        entryType: 'calendar_event',
        content: item.event.content,
        occurredAt: item.event.occurredAt,
        sourceReferences: eventSourceReferences(item.event),
        idempotencyKey: calendarIdempotencyKey(
          connection.providerAccountId,
          item.calendar.calendarId,
          item.event.eventKey,
        ),
      });
      await this.syncStore.saveEventMapping(mappingRecord(connection, item.calendar, item.event, created.id, 'synced'));
      return {
        kind: 'created',
        captured: {
          memoryId: created.id,
          title: item.event.title,
          startAt: item.event.occurredAt,
          preview: preview(item.event.content),
          sourceUrl: item.event.sourceUrl,
        },
      };
    }

    if (item.type === 'update') {
      try {
        await this.memory.updateMemory(context, item.mapping.memoryId, {
          content: item.event.content,
          occurredAt: item.event.occurredAt,
          sourceReferences: eventSourceReferences(item.event),
        });
      } catch (error) {
        if (error instanceof MemoryNotFoundError) {
          await this.syncStore.saveEventMapping(
            mappingRecord(connection, item.calendar, item.event, item.mapping.memoryId, 'suppressed'),
          );
          return { kind: 'suppressed' };
        }
        throw error;
      }
      await this.syncStore.saveEventMapping(
        mappingRecord(connection, item.calendar, item.event, item.mapping.memoryId, 'synced'),
      );
      return { kind: 'updated' };
    }

    if (item.mapping.status === 'synced') {
      try {
        await this.memory.deleteMemory(context, item.mapping.memoryId);
      } catch (error) {
        if (!(error instanceof MemoryNotFoundError)) throw error;
      }
    }
    await this.syncStore.deleteEventMapping(
      context.userId,
      connection.providerAccountId,
      item.calendar.calendarId,
      item.mapping.eventKey,
    );
    return { kind: 'removed' };
  }
}

function toSelectionInput(calendar: GoogleCalendar): CalendarSelectionInput {
  return {
    calendarId: calendar.id,
    summary: calendar.summary,
    timeZone: calendar.timeZone,
    primary: calendar.primary,
  };
}

function overlapsWindow(mapping: CalendarEventMappingRecord, windowStartMs: number, windowEndMs: number): boolean {
  const start = instantMilliseconds(mapping.startAt);
  const end = instantMilliseconds(mapping.endAt);
  return Number.isFinite(start) && Number.isFinite(end) && end > windowStartMs && start < windowEndMs;
}

function instantMilliseconds(instant: string): number {
  return new Date(`${instant.slice(0, 23)}Z`).getTime();
}

function mappingRecord(
  connection: ConnectionRecord,
  calendar: SelectedCalendarRecord,
  event: CalendarEventMemory,
  memoryId: string,
  status: CalendarEventMappingStatus,
): CalendarEventMappingRecord {
  const updatedAt = toInstant(new Date());
  return {
    userId: connection.userId,
    providerAccountId: connection.providerAccountId,
    calendarId: calendar.calendarId,
    eventKey: event.eventKey,
    memoryId,
    contentHash: event.contentHash,
    startAt: toInstant(new Date(event.occurredAt)),
    endAt: toInstant(new Date(event.endAt)),
    status,
    title: event.title,
    sourceUrl: event.sourceUrl,
    updatedAt,
  };
}

function eventSourceReferences(event: CalendarEventMemory): string[] {
  return event.sourceUrl ? [event.sourceUrl] : [];
}

function calendarIdempotencyKey(providerAccountId: string, calendarId: string, eventKey: string): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([providerAccountId, calendarId, eventKey]))
    .digest('hex');
  return `calendar:${digest}`;
}

function preview(content: string): string {
  return content.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_LENGTH);
}
