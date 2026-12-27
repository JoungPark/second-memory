import { CalendarApiError, CalendarClient } from './calendar.client';

const timeMin = '2026-10-01T00:00:00.000Z';
const timeMax = '2027-06-01T00:00:00.000Z';

afterEach(() => jest.restoreAllMocks());

describe('CalendarClient', () => {
  it('lists every page of hidden and visible owner-access calendars and excludes shared calendars', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          items: [
            {
              id: 'alice@example.com',
              summary: 'alice@example.com',
              timeZone: 'Europe/Berlin',
              accessRole: 'owner',
              primary: true,
            },
            {
              id: 'shared-reader@group.calendar.google.com',
              summary: 'Shared read-only',
              timeZone: 'UTC',
              accessRole: 'reader',
            },
            {
              id: 'shared-writer@group.calendar.google.com',
              summary: 'Shared writer',
              timeZone: 'UTC',
              accessRole: 'writer',
            },
            {
              id: 'hidden-owner@group.calendar.google.com',
              summary: 'Side projects',
              timeZone: 'Europe/Berlin',
              accessRole: 'owner',
              hidden: true,
            },
          ],
          nextPageToken: 'page-2',
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          items: [
            {
              id: 'renamed@group.calendar.google.com',
              summary: 'Original name',
              summaryOverride: 'Renamed calendar',
              timeZone: 'America/New_York',
              accessRole: 'owner',
            },
          ],
        }),
      );

    await expect(new CalendarClient().listOwnedCalendars('access-token')).resolves.toEqual([
      {
        id: 'alice@example.com',
        summary: 'alice@example.com',
        timeZone: 'Europe/Berlin',
        primary: true,
      },
      {
        id: 'hidden-owner@group.calendar.google.com',
        summary: 'Side projects',
        timeZone: 'Europe/Berlin',
        primary: false,
      },
      {
        id: 'renamed@group.calendar.google.com',
        summary: 'Renamed calendar',
        timeZone: 'America/New_York',
        primary: false,
      },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(`${firstUrl.origin}${firstUrl.pathname}`).toBe(
      'https://www.googleapis.com/calendar/v3/users/me/calendarList',
    );
    expect(Object.fromEntries(firstUrl.searchParams)).toEqual({
      maxResults: '250',
      minAccessRole: 'owner',
      showHidden: 'true',
    });
    const secondUrl = new URL(String(fetchMock.mock.calls[1][0]));
    expect(secondUrl.searchParams.get('pageToken')).toBe('page-2');
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toEqual({ Authorization: 'Bearer access-token' });
      expect(init?.method).toBe('GET');
    }
  });

  it('rejects malformed calendar list entries', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ items: [{ id: '', accessRole: 'owner' }] }))
      .mockResolvedValueOnce(Response.json({ items: [null] }));

    await expect(new CalendarClient().listOwnedCalendars('access-token')).rejects.toBeInstanceOf(CalendarApiError);
    await expect(new CalendarClient().listOwnedCalendars('access-token')).rejects.toThrow('invalid calendar');
  });

  it('lists default event types in the requested window and follows pagination', async () => {
    const firstEvent = {
      id: 'event-1',
      status: 'confirmed',
      summary: 'Project review',
      start: { dateTime: '2026-12-29T10:00:00+01:00', timeZone: 'Europe/Berlin' },
      end: { dateTime: '2026-12-29T11:00:00+01:00', timeZone: 'Europe/Berlin' },
    };
    const secondEvent = {
      id: 'event-2',
      summary: 'Lunch',
      start: { dateTime: '2026-12-30T12:00:00+01:00' },
      end: { dateTime: '2026-12-30T13:00:00+01:00' },
    };
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ items: [firstEvent], nextPageToken: 'next-events' }))
      .mockResolvedValueOnce(Response.json({ items: [secondEvent] }));

    const client = new CalendarClient();
    const firstPage = await client.listEvents('access-token', 'alice@example.com', {
      timeMin,
      timeMax,
      maxResults: 100,
    });
    expect(firstPage).toEqual({ events: [firstEvent], nextPageToken: 'next-events' });

    const secondPage = await client.listEvents('access-token', 'alice@example.com', {
      timeMin,
      timeMax,
      maxResults: 100,
      pageToken: firstPage.nextPageToken,
    });
    expect(secondPage).toEqual({ events: [secondEvent] });

    const firstUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(`${firstUrl.origin}${firstUrl.pathname}`).toBe(
      'https://www.googleapis.com/calendar/v3/calendars/alice%40example.com/events',
    );
    expect(Object.fromEntries(firstUrl.searchParams)).toEqual({
      timeMin,
      timeMax,
      singleEvents: 'true',
      eventTypes: 'default',
      orderBy: 'startTime',
      maxResults: '100',
    });
    const secondUrl = new URL(String(fetchMock.mock.calls[1][0]));
    expect(secondUrl.searchParams.get('pageToken')).toBe('next-events');
    expect(secondUrl.searchParams.get('timeMin')).toBe(timeMin);
    expect(secondUrl.searchParams.get('timeMax')).toBe(timeMax);
    expect(secondUrl.searchParams.get('singleEvents')).toBe('true');
    expect(secondUrl.searchParams.get('eventTypes')).toBe('default');
    expect(secondUrl.searchParams.get('orderBy')).toBe('startTime');
  });

  it('returns an empty page for an empty response and uses the default page size', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}));

    await expect(new CalendarClient().listEvents('access-token', 'primary', { timeMin, timeMax })).resolves.toEqual({
      events: [],
    });

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/calendar/v3/calendars/primary/events');
    expect(url.searchParams.get('maxResults')).toBe('250');
  });

  it('rejects invalid event windows and page sizes without calling Google', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch');
    const client = new CalendarClient();

    const calls = [
      () => client.listEvents('token', '', { timeMin, timeMax }),
      () => client.listEvents('token', 'primary', { timeMin: 'not-a-date', timeMax }),
      () => client.listEvents('token', 'primary', { timeMin: timeMax, timeMax: timeMin }),
      () => client.listEvents('token', 'primary', { timeMin, timeMax, maxResults: 0 }),
      () => client.listEvents('token', 'primary', { timeMin, timeMax, maxResults: 2501 }),
      () => client.listEvents('token', 'primary', { timeMin, timeMax, maxResults: 1.5 }),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toBeInstanceOf(CalendarApiError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed event entries', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ items: [{ id: 123 }] }))
      .mockResolvedValueOnce(Response.json({ items: [null] }));

    const client = new CalendarClient();
    await expect(client.listEvents('token', 'primary', { timeMin, timeMax })).rejects.toThrow('invalid event');
    await expect(client.listEvents('token', 'primary', { timeMin, timeMax })).rejects.toThrow('invalid event');
  });

  it('maps HTTP, transport, and invalid JSON failures to CalendarApiError', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('forbidden', { status: 403 }))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(Response.json(['not-an-object']));

    const client = new CalendarClient();
    await expect(client.listOwnedCalendars('token')).rejects.toMatchObject({ name: 'CalendarApiError', status: 403 });
    await expect(client.listOwnedCalendars('token')).rejects.toBeInstanceOf(CalendarApiError);
    await expect(client.listOwnedCalendars('token')).rejects.toThrow('invalid response');
  });
});
