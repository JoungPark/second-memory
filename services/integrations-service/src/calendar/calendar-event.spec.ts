import type { GoogleCalendarEvent } from './calendar.client';
import {
  CALENDAR_EVENT_DESCRIPTION_MAX_LENGTH,
  CALENDAR_EVENT_CONTENT_MAX_LENGTH,
  calendarEventContentHash,
  calendarEventKeyFor,
  formatCalendarEvent,
} from './calendar-event';

const sourceUrl = 'https://www.google.com/calendar/event?eid=abc';
const calendarTimeZone = 'Europe/Berlin';

const baseEvent: GoogleCalendarEvent = {
  id: 'event-1',
  status: 'confirmed',
  summary: 'Project review',
  description: 'Review the Q1 roadmap and assign owners.',
  location: 'Meeting room 3',
  organizer: { displayName: 'Alice Chen', email: 'alice@example.com' },
  attendees: [
    { displayName: 'Alice Chen', email: 'alice@example.com', self: true, responseStatus: 'accepted' },
    { displayName: 'Bob Smith' },
    { displayName: 'Priya Patel' },
  ],
  start: { dateTime: '2026-12-29T09:00:00Z', timeZone: 'Europe/Berlin' },
  end: { dateTime: '2026-12-29T10:00:00Z', timeZone: 'Europe/Berlin' },
  htmlLink: sourceUrl,
};

function timedEvent(overrides: Partial<GoogleCalendarEvent> = {}): GoogleCalendarEvent {
  return {
    id: 'timed-event',
    summary: 'Timed event',
    start: { dateTime: '2026-12-29T09:00:00Z', timeZone: 'Europe/Berlin' },
    end: { dateTime: '2026-12-29T10:00:00Z', timeZone: 'Europe/Berlin' },
    htmlLink: sourceUrl,
    ...overrides,
  };
}

describe('formatCalendarEvent', () => {
  it('renders a timed event deterministically with a stable link, timing, and hash', () => {
    const result = formatCalendarEvent(baseEvent, { calendarTimeZone });

    expect(result).toBeDefined();
    expect(result).toMatchObject({
      title: 'Project review',
      occurredAt: '2026-12-29T09:00:00.000Z',
      endAt: '2026-12-29T10:00:00.000Z',
      sourceUrl,
    });
    expect(result?.content).toBe(
      [
        'Project review',
        'When: Tuesday, 29 December 2026, 10:00–11:00 (Europe/Berlin)',
        'Where: Meeting room 3',
        'Organizer: Alice Chen',
        'Attendees: Bob Smith, Priya Patel',
        'Description: Review the Q1 roadmap and assign owners.',
      ].join('\n'),
    );
    expect(result?.eventKey).toMatch(/^[0-9a-f]{64}$/);
    expect(result?.contentHash).toBe(calendarEventContentHash(result!.content, result!.occurredAt, result!.sourceUrl));
    expect(result?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(formatCalendarEvent(baseEvent, { calendarTimeZone })).toEqual(result);
  });

  it('renders cross-day and overnight timed events with dates on both sides', () => {
    const event = timedEvent({
      id: 'overnight',
      summary: 'Deploy window',
      start: { dateTime: '2026-12-29T21:00:00Z', timeZone: 'Europe/Berlin' },
      end: { dateTime: '2026-12-30T00:30:00Z' },
    });

    const result = formatCalendarEvent(event, { calendarTimeZone: 'UTC' });

    expect(result?.content).toContain(
      'When: Tuesday, 29 December 2026, 22:00 – Wednesday, 30 December 2026, 01:30 (Europe/Berlin)',
    );
    expect(result?.occurredAt).toBe('2026-12-29T21:00:00.000Z');
    expect(result?.endAt).toBe('2026-12-30T00:30:00.000Z');
  });

  it('falls back to the calendar time zone when the event has none', () => {
    const event = timedEvent({
      start: { dateTime: '2026-07-01T13:00:00Z' },
      end: { dateTime: '2026-07-01T14:00:00Z' },
    });

    const result = formatCalendarEvent(event, { calendarTimeZone: 'America/New_York' });

    expect(result?.content).toContain('When: Wednesday, 1 July 2026, 09:00–10:00 (America/New_York)');
  });

  it('formats DST transitions correctly and does not depend on the server time zone', () => {
    const springForward = timedEvent({
      id: 'spring',
      start: { dateTime: '2026-03-08T06:30:00Z', timeZone: 'America/New_York' },
      end: { dateTime: '2026-03-08T07:30:00Z', timeZone: 'America/New_York' },
    });
    const fallBack = timedEvent({
      id: 'fall',
      start: { dateTime: '2026-11-01T05:30:00Z', timeZone: 'America/New_York' },
      end: { dateTime: '2026-11-01T07:30:00Z', timeZone: 'America/New_York' },
    });
    const expectedSpring = 'When: Sunday, 8 March 2026, 01:30–03:30 (America/New_York)';
    const expectedFall = 'When: Sunday, 1 November 2026, 01:30–02:30 (America/New_York)';

    const originalTimeZone = process.env.TZ;
    try {
      for (const serverTimeZone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
        process.env.TZ = serverTimeZone;
        expect(formatCalendarEvent(springForward, { calendarTimeZone: 'UTC' })?.content).toContain(expectedSpring);
        expect(formatCalendarEvent(fallBack, { calendarTimeZone: 'UTC' })?.content).toContain(expectedFall);
      }
    } finally {
      if (originalTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    }
  });

  it('renders single-day and multi-day all-day events with inclusive dates', () => {
    const singleDay = {
      id: 'all-day',
      summary: 'Company offsite',
      start: { date: '2027-01-05' },
      end: { date: '2027-01-06' },
      htmlLink: sourceUrl,
    } satisfies GoogleCalendarEvent;

    const single = formatCalendarEvent(singleDay, { calendarTimeZone: 'America/Los_Angeles' });
    expect(single?.content).toBe(
      ['Company offsite', 'When: Tuesday, 5 January 2027 (all day, America/Los_Angeles)'].join('\n'),
    );
    expect(single?.occurredAt).toBe('2027-01-05T08:00:00.000Z');
    expect(single?.endAt).toBe('2027-01-06T08:00:00.000Z');

    const multiDay = {
      ...singleDay,
      start: { date: '2027-01-05' },
      end: { date: '2027-01-08' },
    } satisfies GoogleCalendarEvent;

    const multi = formatCalendarEvent(multiDay, { calendarTimeZone });
    expect(multi?.content).toBe(
      ['Company offsite', 'When: Tuesday, 5 January 2027 – Thursday, 7 January 2027 (all day, Europe/Berlin)'].join(
        '\n',
      ),
    );
    expect(multi?.occurredAt).toBe('2027-01-04T23:00:00.000Z');
    expect(multi?.endAt).toBe('2027-01-07T23:00:00.000Z');
  });

  it('uses an untitled fallback and omits missing optional fields', () => {
    const minimal = {
      id: 'minimal',
      summary: '   ',
      start: { dateTime: '2027-01-05T10:00:00Z' },
      end: { dateTime: '2027-01-05T11:00:00Z' },
    } satisfies GoogleCalendarEvent;

    const result = formatCalendarEvent(minimal, { calendarTimeZone: 'UTC' });
    expect(result).toMatchObject({
      title: 'Untitled event',
      content: 'Untitled event\nWhen: Tuesday, 5 January 2027, 10:00–11:00 (UTC)',
      sourceUrl: '',
    });
    expect(result?.content.split('\n')).toHaveLength(2);
    expect(formatCalendarEvent(minimal, { calendarTimeZone: 'Not/AZone' })?.content).toBe(result?.content);
  });

  it('skips cancelled, declined, non-default, and unusable events', () => {
    const skipped: GoogleCalendarEvent[] = [
      { ...baseEvent, status: 'cancelled' },
      { ...baseEvent, attendees: [{ self: true, responseStatus: 'declined' }] },
      { ...baseEvent, eventType: 'focusTime' },
      { ...baseEvent, start: { dateTime: '2026-12-29T09:00:00', timeZone: 'Europe/Berlin' } },
      { ...baseEvent, end: { dateTime: '2026-12-29T08:00:00Z', timeZone: 'Europe/Berlin' } },
      { ...baseEvent, start: undefined },
      { ...baseEvent, end: { date: '2026-12-29' }, start: { dateTime: '2026-12-29T09:00:00Z' } },
      { ...baseEvent, start: { date: '2027-02-30' }, end: { date: '2027-03-02' } },
      { ...baseEvent, start: { date: '2027-01-05' }, end: { date: '2027-01-05' } },
      { ...baseEvent, start: { date: '2027-01-05' }, end: { date: '2027-01-04' } },
    ];

    for (const event of skipped) {
      expect(formatCalendarEvent(event, { calendarTimeZone })).toBeUndefined();
    }
  });

  it('caps titles, descriptions, attendee lists, and total content length', () => {
    const attendees = [
      ...Array.from({ length: 13 }, (_, index) => ({ displayName: `Attendee ${index + 1}` })),
      { displayName: 'Self', self: true, responseStatus: 'accepted' },
    ];
    const result = formatCalendarEvent(
      timedEvent({
        summary: 'T'.repeat(600),
        location: 'L'.repeat(700),
        organizer: { displayName: 'O'.repeat(400) },
        attendees,
        description: 'D'.repeat(5000),
      }),
      { calendarTimeZone },
    );

    expect(result).toBeDefined();
    const lines = result!.content.split('\n');
    expect(result!.title).toHaveLength(500);
    expect(result!.title.endsWith('…')).toBe(true);
    expect(lines[0]).toBe(result!.title);
    expect(lines[2]).toBe(`Where: ${'L'.repeat(499)}…`);
    expect(lines[3]).toBe(`Organizer: ${'O'.repeat(299)}…`);
    expect(lines[4]).toContain('Attendee 10');
    expect(lines[4]).not.toContain('Attendee 11');
    expect(lines[4]).not.toContain('Self');
    expect(lines[4]).toContain(', and 3 others');

    const description = lines[5]!.slice('Description: '.length);
    expect(description).toHaveLength(CALENDAR_EVENT_DESCRIPTION_MAX_LENGTH);
    expect(description.endsWith('…')).toBe(true);
    expect(result!.content.length).toBeLessThanOrEqual(CALENDAR_EVENT_CONTENT_MAX_LENGTH);
  });
});

describe('calendar event identity and hash', () => {
  it('keeps single-event identity stable when details change and changes it when the event ID changes', () => {
    const original = calendarEventKeyFor(baseEvent);
    const renamed: GoogleCalendarEvent = {
      ...baseEvent,
      id: baseEvent.id,
      summary: 'Renamed',
      start: { dateTime: '2027-01-10T09:00:00Z', timeZone: 'Europe/Berlin' },
    };
    const moved = calendarEventKeyFor(renamed);
    const other = calendarEventKeyFor({ ...baseEvent, id: 'event-2' });

    expect(original).toMatch(/^[0-9a-f]{64}$/);
    expect(moved).toBe(original);
    expect(other).not.toBe(original);
  });

  it('identifies recurring instances by series and original start time, including after they move', () => {
    const instance = {
      id: 'instance-1',
      recurringEventId: 'series-1',
      originalStartTime: { dateTime: '2026-12-01T09:00:00+01:00', timeZone: 'Europe/Berlin' },
    };
    const moved = {
      ...instance,
      id: 'instance-moved',
      start: { dateTime: '2026-12-09T11:00:00+01:00', timeZone: 'Europe/Berlin' },
    };
    const original = calendarEventKeyFor(instance);

    expect(calendarEventKeyFor(moved)).toBe(original);
    expect(calendarEventKeyFor({ ...instance, originalStartTime: { date: '2026-12-08' } })).not.toBe(original);
    expect(calendarEventKeyFor({ ...instance, recurringEventId: undefined })).not.toBe(original);

    const allDayInstance = {
      id: 'all-day-instance',
      recurringEventId: 'series-1',
      originalStartTime: { date: '2026-12-01' },
    };
    expect(calendarEventKeyFor({ ...allDayInstance, id: 'moved-id' })).toBe(calendarEventKeyFor(allDayInstance));
  });

  it('hashes content, start instant, and source link together', () => {
    const content = 'Memory text';
    const occurredAt = '2026-12-29T09:00:00.000Z';
    const original = calendarEventContentHash(content, occurredAt, sourceUrl);

    expect(original).toMatch(/^[0-9a-f]{64}$/);
    expect(calendarEventContentHash(content, occurredAt, sourceUrl)).toBe(original);
    expect(calendarEventContentHash(`${content} changed`, occurredAt, sourceUrl)).not.toBe(original);
    expect(calendarEventContentHash(content, '2026-12-30T09:00:00.000Z', sourceUrl)).not.toBe(original);
    expect(calendarEventContentHash(content, occurredAt, `${sourceUrl}-changed`)).not.toBe(original);

    const originalResult = formatCalendarEvent(baseEvent, { calendarTimeZone });
    const newLinkResult = formatCalendarEvent({ ...baseEvent, htmlLink: `${sourceUrl}-new` }, { calendarTimeZone });
    expect(newLinkResult?.content).toBe(originalResult?.content);
    expect(newLinkResult?.contentHash).not.toBe(originalResult?.contentHash);
    expect(formatCalendarEvent(baseEvent, { calendarTimeZone })?.contentHash).toBe(originalResult?.contentHash);
  });
});
