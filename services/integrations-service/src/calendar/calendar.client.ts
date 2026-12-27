import { Injectable } from '@nestjs/common';

const CALENDAR_API_BASE_URL = 'https://www.googleapis.com/calendar/v3';
const REQUEST_TIMEOUT_MS = 10_000;
const CALENDAR_PAGE_SIZE = 250;
const DEFAULT_EVENT_PAGE_SIZE = 250;
const MAX_EVENT_PAGE_SIZE = 2500;

export interface GoogleCalendar {
  id: string;
  summary: string;
  timeZone: string;
  primary: boolean;
}

export interface CalendarEventDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface CalendarEventPerson {
  email?: string;
  displayName?: string;
  self?: boolean;
  responseStatus?: string;
  organizer?: boolean;
}

export interface GoogleCalendarEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  eventType?: string;
  start?: CalendarEventDateTime;
  end?: CalendarEventDateTime;
  organizer?: CalendarEventPerson;
  attendees?: CalendarEventPerson[];
  recurringEventId?: string;
  originalStartTime?: CalendarEventDateTime;
}

export interface ListCalendarEventsOptions {
  timeMin: string;
  timeMax: string;
  maxResults?: number;
  pageToken?: string;
}

export interface CalendarEventList {
  events: GoogleCalendarEvent[];
  nextPageToken?: string;
}

export class CalendarApiError extends Error {
  constructor(
    message = 'Google Calendar API request failed',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'CalendarApiError';
  }
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

@Injectable()
export class CalendarClient {
  async listOwnedCalendars(accessToken: string): Promise<GoogleCalendar[]> {
    const calendars: GoogleCalendar[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        maxResults: String(CALENDAR_PAGE_SIZE),
        minAccessRole: 'owner',
        showHidden: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const payload = await this.requestJson(
        `${CALENDAR_API_BASE_URL}/users/me/calendarList?${params.toString()}`,
        accessToken,
      );
      const items = Array.isArray(payload.items) ? payload.items : [];
      for (const raw of items) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new CalendarApiError('Google Calendar API returned an invalid calendar');
        }
        const entry = raw as Record<string, unknown>;
        const id = nonEmptyString(entry.id);
        if (!id) throw new CalendarApiError('Google Calendar API returned an invalid calendar');
        if (entry.accessRole !== 'owner') continue;

        calendars.push({
          id,
          summary: nonEmptyString(entry.summaryOverride) ?? nonEmptyString(entry.summary) ?? id,
          timeZone: nonEmptyString(entry.timeZone) ?? 'UTC',
          primary: entry.primary === true,
        });
      }

      pageToken = nonEmptyString(payload.nextPageToken);
    } while (pageToken);

    return calendars;
  }

  async listEvents(
    accessToken: string,
    calendarId: string,
    options: ListCalendarEventsOptions,
  ): Promise<CalendarEventList> {
    if (!calendarId) throw new CalendarApiError('Calendar ID is required');
    const timeMin = Date.parse(options.timeMin);
    const timeMax = Date.parse(options.timeMax);
    if (!Number.isFinite(timeMin) || !Number.isFinite(timeMax) || timeMin >= timeMax) {
      throw new CalendarApiError('A valid event window with timeMin before timeMax is required');
    }
    const maxResults = options.maxResults ?? DEFAULT_EVENT_PAGE_SIZE;
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_EVENT_PAGE_SIZE) {
      throw new CalendarApiError('Invalid event page size');
    }

    const params = new URLSearchParams({
      timeMin: options.timeMin,
      timeMax: options.timeMax,
      singleEvents: 'true',
      eventTypes: 'default',
      orderBy: 'startTime',
      maxResults: String(maxResults),
    });
    if (options.pageToken) params.set('pageToken', options.pageToken);

    const payload = await this.requestJson(
      `${CALENDAR_API_BASE_URL}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      accessToken,
    );
    const items = Array.isArray(payload.items) ? payload.items : [];
    const events: GoogleCalendarEvent[] = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new CalendarApiError('Google Calendar API returned an invalid event');
      }
      const event = raw as unknown as GoogleCalendarEvent;
      if (typeof event.id !== 'string' || !event.id) {
        throw new CalendarApiError('Google Calendar API returned an invalid event');
      }
      events.push(event);
    }

    const nextPageToken = nonEmptyString(payload.nextPageToken);
    return { events, ...(nextPageToken === undefined ? {} : { nextPageToken }) };
  }

  private async requestJson(url: string, accessToken: string): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: 'error',
      });
    } catch {
      throw new CalendarApiError();
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new CalendarApiError('Google Calendar API request failed', response.status);
    }
    try {
      const payload = (await response.json()) as unknown;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error();
      return payload as Record<string, unknown>;
    } catch {
      throw new CalendarApiError('Google Calendar API returned an invalid response');
    }
  }
}
