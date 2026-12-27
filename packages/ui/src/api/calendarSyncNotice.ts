import type { CalendarSyncResponse } from '@second-memory/shared-types';

export type CalendarSyncNoticeTone = 'success' | 'warning' | 'error';

export interface CalendarSyncNotice {
  message: string;
  tone: CalendarSyncNoticeTone;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function formatCalendarSyncNotice(sync: CalendarSyncResponse): CalendarSyncNotice {
  if (sync.calendars.length === 0) {
    return { message: 'No calendars are selected. Choose calendars, then sync again.', tone: 'warning' };
  }

  const failed = sync.calendars.filter((calendar) => calendar.status === 'failed');
  const remaining = sync.calendars.reduce((sum, calendar) => sum + calendar.remaining, 0);
  const created = sync.calendars.reduce((sum, calendar) => sum + calendar.created, 0);
  const updated = sync.calendars.reduce((sum, calendar) => sum + calendar.updated, 0);
  const removed = sync.calendars.reduce((sum, calendar) => sum + calendar.removed, 0);
  const unchanged = sync.calendars.reduce((sum, calendar) => sum + calendar.unchanged, 0);
  const changed = created + updated + removed;

  if (failed.length > 0) {
    const names = failed.map((calendar) => calendar.summary || calendar.calendarId).join(', ');
    const parts = [`Could not finish syncing: ${names}.`];
    if (changed > 0) parts.push(`Saved ${plural(changed, 'change')}.`);
    if (remaining > 0) parts.push(`${plural(remaining, 'change')} remaining.`);
    parts.push('Choose Sync now to retry.');
    return { message: parts.join(' '), tone: 'error' };
  }

  if (remaining > 0) {
    return {
      message: `Calendar sync is not finished. ${plural(remaining, 'change')} remaining. Choose Sync now again to continue.`,
      tone: 'warning',
    };
  }

  if (changed === 0) {
    return {
      message: `Calendar sync finished. No calendar changes were found${unchanged > 0 ? ` (${unchanged} unchanged)` : ''}.`,
      tone: 'success',
    };
  }

  const parts = ['Calendar sync finished.'];
  if (created > 0) parts.push(`Created ${plural(created, 'memory', 'memories')}.`);
  if (updated > 0) parts.push(`Updated ${plural(updated, 'memory', 'memories')}.`);
  if (removed > 0) parts.push(`Removed ${plural(removed, 'memory', 'memories')}.`);
  if (unchanged > 0) parts.push(`${unchanged} unchanged.`);
  return { message: parts.join(' '), tone: 'success' };
}
