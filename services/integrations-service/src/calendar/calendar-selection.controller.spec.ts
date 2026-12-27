import {
  BadRequestException,
  ConflictException,
  INestApplication,
  NotFoundException,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IdentityClientService, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { CalendarSelectionController } from './calendar-selection.controller';
import { CalendarSelectionService } from './calendar-selection.service';

const context = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};
const connectionId = '00000000-0000-4000-8000-000000000003';
const calendarId = 'work@group.calendar.google.com';

const responseBody = {
  connectionId,
  calendars: [
    {
      id: 'alice@example.com',
      summary: 'alice@example.com',
      timeZone: 'Europe/Berlin',
      primary: true,
      selected: false,
    },
    {
      id: calendarId,
      summary: 'Work',
      timeZone: 'UTC',
      primary: false,
      selected: true,
    },
  ],
};

describe('CalendarSelectionController', () => {
  let app: INestApplication;
  let baseUrl: string;
  const service = {
    listCalendars: jest.fn(),
    updateSelection: jest.fn(),
  };
  const identity = { resolveIdentity: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CalendarSelectionController],
      providers: [
        { provide: CalendarSelectionService, useValue: service },
        { provide: IdentityClientService, useValue: identity },
        UserServiceAuthGuard,
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    identity.resolveIdentity.mockResolvedValue(context);
  });

  it('requires a Firebase bearer token for both routes', async () => {
    const get = await fetch(`${baseUrl}/v1/integrations/calendar/calendars?connectionId=${connectionId}`);
    expect(get.status).toBe(401);

    const put = await fetch(`${baseUrl}/v1/integrations/calendar/selection`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ connectionId, calendarIds: [calendarId] }),
    });
    expect(put.status).toBe(401);
    expect(service.listCalendars).not.toHaveBeenCalled();
    expect(service.updateSelection).not.toHaveBeenCalled();
  });

  it('validates the calendar list query and returns the resolved account calendars', async () => {
    service.listCalendars.mockResolvedValueOnce(responseBody);

    const response = await fetch(`${baseUrl}/v1/integrations/calendar/calendars?connectionId=${connectionId}`, {
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(responseBody);
    expect(service.listCalendars).toHaveBeenCalledWith(context, connectionId);

    for (const query of ['', '?connectionId=not-a-uuid', `?connectionId=${connectionId}&extra=true`]) {
      const invalid = await fetch(`${baseUrl}/v1/integrations/calendar/calendars${query}`, {
        headers: { authorization: 'Bearer firebase-token' },
      });
      expect(invalid.status).toBe(400);
    }
    expect(service.listCalendars).toHaveBeenCalledTimes(1);
  });

  it('validates selection payloads and saves the selected calendar IDs', async () => {
    service.updateSelection.mockResolvedValueOnce(responseBody);

    const response = await fetch(`${baseUrl}/v1/integrations/calendar/selection`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
      body: JSON.stringify({ connectionId, calendarIds: [calendarId] }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(responseBody);
    expect(service.updateSelection).toHaveBeenCalledWith(context, connectionId, [calendarId]);

    for (const body of [
      {},
      { connectionId },
      { connectionId, calendarIds: 'not-an-array' },
      { connectionId, calendarIds: [123] },
      { connectionId, calendarIds: [''] },
      { connectionId: 'not-a-uuid', calendarIds: [] },
      { connectionId, calendarIds: [], extra: true },
    ]) {
      const invalid = await fetch(`${baseUrl}/v1/integrations/calendar/selection`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
        body: JSON.stringify(body),
      });
      expect(invalid.status).toBe(400);
    }
    expect(service.updateSelection).toHaveBeenCalledTimes(1);
  });

  it('accepts an empty selection', async () => {
    const empty = {
      connectionId,
      calendars: responseBody.calendars.map((calendar) => ({ ...calendar, selected: false })),
    };
    service.updateSelection.mockResolvedValueOnce(empty);

    const response = await fetch(`${baseUrl}/v1/integrations/calendar/selection`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
      body: JSON.stringify({ connectionId, calendarIds: [] }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(empty);
    expect(service.updateSelection).toHaveBeenCalledWith(context, connectionId, []);
  });

  it('maps service errors to HTTP responses', async () => {
    const cases: Array<[unknown, number]> = [
      [new ConflictException({ statusCode: 409, code: 'NEEDS_REAUTH', message: 'Reconnect' }), 409],
      [new BadRequestException('One or more calendars are not available'), 400],
      [new NotFoundException('Connection not found'), 404],
      [new ServiceUnavailableException('Google Calendar unavailable'), 503],
    ];
    for (const [error, status] of cases) {
      service.listCalendars.mockRejectedValueOnce(error);
      const response = await fetch(`${baseUrl}/v1/integrations/calendar/calendars?connectionId=${connectionId}`, {
        headers: { authorization: 'Bearer firebase-token' },
      });
      expect(response.status).toBe(status);
    }

    service.updateSelection.mockRejectedValueOnce(new BadRequestException('One or more calendars are not available'));
    const badSelection = await fetch(`${baseUrl}/v1/integrations/calendar/selection`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
      body: JSON.stringify({ connectionId, calendarIds: ['missing'] }),
    });
    expect(badSelection.status).toBe(400);
  });
});
