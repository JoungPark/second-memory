import { createHash } from 'node:crypto';
import type { CalendarEventDateTime, CalendarEventPerson, GoogleCalendarEvent } from './calendar.client';

const DATE_LOCALE = 'en-GB';
const DAY_MS = 24 * 60 * 60 * 1000;
const UNTITLED_EVENT = 'Untitled event';
const TITLE_MAX_LENGTH = 500;
const LOCATION_MAX_LENGTH = 500;
const ORGANIZER_MAX_LENGTH = 300;
const ATTENDEE_LABEL_MAX_LENGTH = 200;

export const CALENDAR_EVENT_DESCRIPTION_MAX_LENGTH = 2000;
export const CALENDAR_EVENT_MAX_LISTED_ATTENDEES = 10;
export const CALENDAR_EVENT_CONTENT_MAX_LENGTH = 10_000;

const TIMED_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CalendarEventFormatOptions {
  calendarTimeZone: string;
}

export interface CalendarEventMemory {
  eventKey: string;
  title: string;
  content: string;
  occurredAt: string;
  endAt: string;
  sourceUrl: string;
  contentHash: string;
}

interface DateOnly {
  year: number;
  month: number;
  day: number;
  utcMs: number;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const numericFormatters = new Map<string, Intl.DateTimeFormat>();
const labelFormatters = new Map<string, Intl.DateTimeFormat>();

function numericFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = numericFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(DATE_LOCALE, {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    numericFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function labelFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = labelFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(DATE_LOCALE, {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    labelFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function partsMap(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  const values: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = part.value;
  }
  return values;
}

function zonedParts(date: Date, timeZone: string): ZonedParts {
  const values = partsMap(numericFormatter(timeZone), date);
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function validTimeZone(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    numericFormatter(value);
    return value;
  } catch {
    return undefined;
  }
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseTimedDateTime(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const match = TIMED_DATE_TIME.exec(value);
  if (!match) return undefined;
  const [, rawYear, rawMonth, rawDay, rawHour, rawMinute, rawSecond, rawOffset] = match;
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);
  const hour = Number(rawHour);
  const minute = Number(rawMinute);
  const second = Number(rawSecond);
  if (!validDateParts(year, month, day) || hour > 23 || minute > 59 || second > 59) return undefined;
  if (rawOffset !== 'Z') {
    const [offsetHour, offsetMinute] = rawOffset!.slice(1).split(':').map(Number);
    if ((offsetHour ?? 0) > 23 || (offsetMinute ?? 0) > 59) return undefined;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed) : undefined;
}

function parseDateOnly(value: string | undefined): DateOnly | undefined {
  if (!value) return undefined;
  const match = DATE_ONLY.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!validDateParts(year, month, day)) return undefined;
  return { year, month, day, utcMs: Date.UTC(year, month - 1, day) };
}

function zonedMidnightToInstant(date: DateOnly, timeZone: string): Date {
  const target = Date.UTC(date.year, date.month - 1, date.day);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(new Date(guess), timeZone);
    const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const difference = target - represented;
    if (difference === 0) break;
    guess += difference;
  }
  return new Date(guess);
}

function formatLabel(date: Date, timeZone: string): string {
  const values = partsMap(labelFormatter(timeZone), date);
  return `${values.weekday}, ${values.day} ${values.month} ${values.year}`;
}

function formatClock(parts: ZonedParts): string {
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

function collapseWhitespace(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  if (maxLength <= 1) return value.slice(0, Math.max(maxLength, 0));
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function personLabel(person: CalendarEventPerson | undefined, maxLength: number): string {
  if (!person) return '';
  const displayName = collapseWhitespace(person.displayName);
  return truncateText(displayName || collapseWhitespace(person.email), maxLength);
}

function formatAttendees(attendees: CalendarEventPerson[]): string {
  const labels = attendees
    .filter((attendee) => attendee.self !== true)
    .map((attendee) => personLabel(attendee, ATTENDEE_LABEL_MAX_LENGTH))
    .filter(Boolean);
  if (labels.length === 0) return '';

  const shown = labels.slice(0, CALENDAR_EVENT_MAX_LISTED_ATTENDEES);
  const remaining = labels.length - shown.length;
  let text = shown.join(', ');
  if (remaining > 0) {
    text += shown.length === 1 ? ` and ${remaining} others` : `, and ${remaining} others`;
  }
  return text;
}

function isSkippedEvent(event: GoogleCalendarEvent): boolean {
  if (event.status === 'cancelled') return true;
  if (typeof event.eventType === 'string' && event.eventType !== '' && event.eventType !== 'default') return true;
  return (event.attendees ?? []).some((attendee) => attendee.self === true && attendee.responseStatus === 'declined');
}

function formatTimedEvent(
  event: GoogleCalendarEvent,
  calendarTimeZone: string,
): { when: string; occurredAt: string; endAt: string } | undefined {
  const start = parseTimedDateTime(event.start?.dateTime);
  const end = parseTimedDateTime(event.end?.dateTime);
  if (!start || !end || end.getTime() < start.getTime()) return undefined;

  const displayTimeZone =
    validTimeZone(event.start?.timeZone) ??
    validTimeZone(event.end?.timeZone) ??
    validTimeZone(calendarTimeZone) ??
    'UTC';
  const startParts = zonedParts(start, displayTimeZone);
  const endParts = zonedParts(end, displayTimeZone);
  const sameDay =
    startParts.year === endParts.year && startParts.month === endParts.month && startParts.day === endParts.day;

  const startLabel = formatLabel(start, displayTimeZone);
  const endLabel = formatLabel(end, displayTimeZone);
  const when = sameDay
    ? `${startLabel}, ${formatClock(startParts)}–${formatClock(endParts)} (${displayTimeZone})`
    : `${startLabel}, ${formatClock(startParts)} – ${endLabel}, ${formatClock(endParts)} (${displayTimeZone})`;

  return {
    when,
    occurredAt: start.toISOString(),
    endAt: end.toISOString(),
  };
}

function formatAllDayEvent(
  event: GoogleCalendarEvent,
  calendarTimeZone: string,
): { when: string; occurredAt: string; endAt: string } | undefined {
  const start = parseDateOnly(event.start?.date);
  const endExclusive = parseDateOnly(event.end?.date);
  if (!start || !endExclusive || endExclusive.utcMs <= start.utcMs) return undefined;

  const timeZone = validTimeZone(calendarTimeZone) ?? 'UTC';
  const inclusiveEndMs = endExclusive.utcMs - DAY_MS;
  const startLabel = formatLabel(new Date(start.utcMs), 'UTC');
  const endLabel = formatLabel(new Date(inclusiveEndMs), 'UTC');
  const when =
    start.utcMs === inclusiveEndMs
      ? `${startLabel} (all day, ${timeZone})`
      : `${startLabel} – ${endLabel} (all day, ${timeZone})`;

  return {
    when,
    occurredAt: zonedMidnightToInstant(start, timeZone).toISOString(),
    endAt: zonedMidnightToInstant(endExclusive, timeZone).toISOString(),
  };
}

export function calendarEventKeyFor(
  event: Pick<GoogleCalendarEvent, 'id' | 'recurringEventId' | 'originalStartTime'>,
): string {
  if (!event.id) throw new Error('Calendar event ID is required');
  const originalStart = originalStartValue(event.originalStartTime);
  const identity =
    event.recurringEventId && originalStart
      ? `recurring\u0000${event.recurringEventId}\u0000${originalStart}`
      : `single\u0000${event.id}`;
  return createHash('sha256').update(identity).digest('hex');
}

function originalStartValue(originalStartTime: CalendarEventDateTime | undefined): string | undefined {
  const dateTime = originalStartTime?.dateTime?.trim();
  if (dateTime) return dateTime;
  const date = originalStartTime?.date?.trim();
  return date || undefined;
}

export function calendarEventContentHash(content: string, occurredAt: string, sourceUrl: string): string {
  return createHash('sha256')
    .update(JSON.stringify([content, occurredAt, sourceUrl]))
    .digest('hex');
}

export function formatCalendarEvent(
  event: GoogleCalendarEvent,
  options: CalendarEventFormatOptions,
): CalendarEventMemory | undefined {
  if (isSkippedEvent(event)) return undefined;

  const timing =
    event.start?.dateTime || event.end?.dateTime
      ? formatTimedEvent(event, options.calendarTimeZone)
      : formatAllDayEvent(event, options.calendarTimeZone);
  if (!timing) return undefined;

  const title = truncateText(collapseWhitespace(event.summary), TITLE_MAX_LENGTH) || UNTITLED_EVENT;
  const location = truncateText(collapseWhitespace(event.location), LOCATION_MAX_LENGTH);
  const organizer = personLabel(event.organizer, ORGANIZER_MAX_LENGTH);
  const attendees = formatAttendees(event.attendees ?? []);
  const description = truncateText(collapseWhitespace(event.description), CALENDAR_EVENT_DESCRIPTION_MAX_LENGTH);
  const sourceUrl = event.htmlLink?.trim() ?? '';

  const lines = [title, `When: ${timing.when}`];
  if (location) lines.push(`Where: ${location}`);
  if (organizer) lines.push(`Organizer: ${organizer}`);
  if (attendees) lines.push(`Attendees: ${attendees}`);
  if (description) lines.push(`Description: ${description}`);

  let content = lines.join('\n');
  if (content.length > CALENDAR_EVENT_CONTENT_MAX_LENGTH) {
    content = truncateText(content, CALENDAR_EVENT_CONTENT_MAX_LENGTH);
  }

  return {
    eventKey: calendarEventKeyFor(event),
    title,
    content,
    occurredAt: timing.occurredAt,
    endAt: timing.endAt,
    sourceUrl,
    contentHash: calendarEventContentHash(content, timing.occurredAt, sourceUrl),
  };
}
