import type { CalendarSyncCalendarResult, CalendarSyncResponse } from '@second-memory/shared-types';
import { describe, expect, it } from 'vitest';
import { formatCalendarSyncNotice } from './calendarSyncNotice';

const connectionId = '00000000-0000-4000-8000-000000000003';

function calendar(overrides: Partial<CalendarSyncCalendarResult> = {}): CalendarSyncCalendarResult {
  return {
    calendarId: 'alice@example.com',
    summary: 'alice@example.com',
    status: 'completed',
    created: 0,
    updated: 0,
    removed: 0,
    unchanged: 0,
    remaining: 0,
    captured: [],
    ...overrides,
  };
}

function sync(calendars: CalendarSyncCalendarResult[]): CalendarSyncResponse {
  return { connectionId, calendars };
}

describe('formatCalendarSyncNotice', () => {
  it('warns when no calendars are selected', () => {
    expect(formatCalendarSyncNotice(sync([]))).toEqual({
      message: 'No calendars are selected. Choose calendars, then sync again.',
      tone: 'warning',
    });
  });

  it('reports created, updated, removed, and unchanged totals for a completed sync', () => {
    expect(
      formatCalendarSyncNotice(
        sync([
          calendar({ created: 1, updated: 1, removed: 1, unchanged: 2 }),
          calendar({ calendarId: 'work', summary: 'Work', updated: 1, unchanged: 1 }),
        ]),
      ),
    ).toEqual({
      message: 'Calendar sync finished. Created 1 memory. Updated 2 memories. Removed 1 memory. 3 unchanged.',
      tone: 'success',
    });

    expect(formatCalendarSyncNotice(sync([calendar({ unchanged: 2 })]))).toEqual({
      message: 'Calendar sync finished. No calendar changes were found (2 unchanged).',
      tone: 'success',
    });
    expect(formatCalendarSyncNotice(sync([calendar()]))).toEqual({
      message: 'Calendar sync finished. No calendar changes were found.',
      tone: 'success',
    });
  });

  it('asks the user to sync again when work remains', () => {
    expect(
      formatCalendarSyncNotice(
        sync([
          calendar({ status: 'remaining', remaining: 2 }),
          calendar({ calendarId: 'work', summary: 'Work', status: 'remaining', remaining: 1 }),
        ]),
      ),
    ).toEqual({
      message: 'Calendar sync is not finished. 3 changes remaining. Choose Sync now again to continue.',
      tone: 'warning',
    });
  });

  it('reports failed calendars, saved changes, and remaining work', () => {
    expect(
      formatCalendarSyncNotice(
        sync([
          calendar({ calendarId: 'work', summary: 'Work', status: 'failed', created: 1, remaining: 2 }),
          calendar({ created: 1 }),
        ]),
      ),
    ).toEqual({
      message: 'Could not finish syncing: Work. Saved 2 changes. 2 changes remaining. Choose Sync now to retry.',
      tone: 'error',
    });

    expect(
      formatCalendarSyncNotice(sync([calendar({ calendarId: 'work', summary: 'Work', status: 'failed' })])),
    ).toEqual({
      message: 'Could not finish syncing: Work. Choose Sync now to retry.',
      tone: 'error',
    });

    expect(
      formatCalendarSyncNotice(sync([calendar({ calendarId: 'work', summary: '', status: 'failed', remaining: 1 })])),
    ).toEqual({
      message: 'Could not finish syncing: work. 1 change remaining. Choose Sync now to retry.',
      tone: 'error',
    });
  });
});
