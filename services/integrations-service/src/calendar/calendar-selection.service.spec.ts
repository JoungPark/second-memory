import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { RequestContext } from '@second-memory/shared-types';
import type { ConnectionRecord } from '../connections/connection-record';
import type { DynamoConnectionsStore } from '../connections/dynamo-connections-store';
import {
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  GMAIL_READONLY_SCOPE,
} from '../connections/google-oauth.client';
import { ConnectionNeedsReauthError, type GoogleTokenService } from '../connections/google-token.service';
import { CalendarApiError, type CalendarClient, type GoogleCalendar } from './calendar.client';
import { CalendarGoogleAccessService } from './calendar-google-access.service';
import type { DynamoCalendarSelectionStore, SelectedCalendarRecord } from './calendar-selection-store';
import { CalendarSelectionService } from './calendar-selection.service';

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

const primary: GoogleCalendar = {
  id: 'alice@example.com',
  summary: 'alice@example.com',
  timeZone: 'Europe/Berlin',
  primary: true,
};
const work: GoogleCalendar = {
  id: 'work@group.calendar.google.com',
  summary: 'Work',
  timeZone: 'America/New_York',
  primary: false,
};

const calendarScopes = [
  'openid',
  'email',
  GMAIL_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
];

function connectionRecord(overrides: Partial<ConnectionRecord> = {}): ConnectionRecord {
  return {
    connectionId,
    userId: alice.userId,
    provider: 'google',
    providerAccountId,
    email: 'alice@example.com',
    scopes: calendarScopes,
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

function fixture() {
  const connections = { findById: jest.fn() };
  const googleTokens = { getAccessToken: jest.fn() };
  const calendarClient = { listOwnedCalendars: jest.fn() };
  const store = {
    getSelectionState: jest.fn(),
    initializeSelection: jest.fn(),
    listSelectedCalendars: jest.fn(),
    replaceSelection: jest.fn(),
  };

  connections.findById.mockResolvedValue(connectionRecord());
  googleTokens.getAccessToken.mockResolvedValue('access-token');
  calendarClient.listOwnedCalendars.mockResolvedValue([primary, work]);
  store.getSelectionState.mockResolvedValue(undefined);
  store.initializeSelection.mockResolvedValue(true);
  store.listSelectedCalendars.mockResolvedValue([]);
  store.replaceSelection.mockResolvedValue(undefined);

  const googleAccess = new CalendarGoogleAccessService(
    connections as unknown as DynamoConnectionsStore,
    googleTokens as unknown as GoogleTokenService,
  );
  const service = new CalendarSelectionService(
    googleAccess,
    calendarClient as unknown as CalendarClient,
    store as unknown as DynamoCalendarSelectionStore,
  );
  return { service, connections, googleTokens, calendarClient, store };
}

const expectedCalendars = (selectedIds: string[]) =>
  [primary, work].map((calendar) => ({
    id: calendar.id,
    summary: calendar.summary,
    timeZone: calendar.timeZone,
    primary: calendar.primary,
    selected: selectedIds.includes(calendar.id),
  }));

describe('CalendarSelectionService', () => {
  it('lists live calendars and preselects the primary calendar when selection was never initialized', async () => {
    const { service, connections, googleTokens, calendarClient, store } = fixture();
    store.listSelectedCalendars.mockResolvedValueOnce([selectedRecord(primary)]);

    const result = await service.listCalendars(alice, connectionId);

    expect(result).toEqual({ connectionId, calendars: expectedCalendars([primary.id]) });
    expect(connections.findById).toHaveBeenCalledWith(alice.userId, connectionId);
    expect(googleTokens.getAccessToken).toHaveBeenCalledWith(connectionRecord());
    expect(calendarClient.listOwnedCalendars).toHaveBeenCalledWith('access-token');
    expect(store.getSelectionState).toHaveBeenCalledWith(alice.userId, providerAccountId);
    expect(store.initializeSelection).toHaveBeenCalledWith(
      alice.userId,
      providerAccountId,
      { calendarId: primary.id, summary: primary.summary, timeZone: primary.timeZone, primary: true },
      expect.any(Date),
    );
    expect(store.listSelectedCalendars).toHaveBeenCalledWith(alice.userId, providerAccountId);
  });

  it('does not reseed a selection that is already initialized, including an empty one', async () => {
    const { service, store } = fixture();
    store.getSelectionState.mockResolvedValueOnce({
      userId: alice.userId,
      providerAccountId,
      selectionInitialized: true,
      updatedAt,
    });

    const result = await service.listCalendars(alice, connectionId);

    expect(result).toEqual({ connectionId, calendars: expectedCalendars([]) });
    expect(store.initializeSelection).not.toHaveBeenCalled();
    expect(store.replaceSelection).not.toHaveBeenCalled();
  });

  it('marks selection initialized without a primary when the live list has no primary calendar', async () => {
    const { service, calendarClient, store } = fixture();
    calendarClient.listOwnedCalendars.mockResolvedValueOnce([work]);

    const result = await service.listCalendars(alice, connectionId);

    expect(result).toEqual({
      connectionId,
      calendars: [{ id: work.id, summary: work.summary, timeZone: work.timeZone, primary: false, selected: false }],
    });
    expect(store.initializeSelection).not.toHaveBeenCalled();
    expect(store.replaceSelection).toHaveBeenCalledWith(alice.userId, providerAccountId, [], expect.any(Date));
  });

  it('returns the stored selection for an initialized connection', async () => {
    const { service, store } = fixture();
    store.getSelectionState.mockResolvedValueOnce({
      userId: alice.userId,
      providerAccountId,
      selectionInitialized: true,
      updatedAt,
    });
    store.listSelectedCalendars.mockResolvedValueOnce([selectedRecord(work)]);

    const result = await service.listCalendars(alice, connectionId);

    expect(result).toEqual({ connectionId, calendars: expectedCalendars([work.id]) });
    expect(store.initializeSelection).not.toHaveBeenCalled();
  });

  it('validates selected IDs against the live owner list and replaces the selection', async () => {
    const { service, store } = fixture();

    const result = await service.updateSelection(alice, connectionId, [work.id, work.id]);

    expect(result).toEqual({ connectionId, calendars: expectedCalendars([work.id]) });
    expect(store.replaceSelection).toHaveBeenCalledWith(
      alice.userId,
      providerAccountId,
      [{ calendarId: work.id, summary: work.summary, timeZone: work.timeZone, primary: false }],
      expect.any(Date),
    );
    expect(store.initializeSelection).not.toHaveBeenCalled();
    expect(store.getSelectionState).not.toHaveBeenCalled();
  });

  it('saves an empty selection as initialized and returns no selected calendars', async () => {
    const { service, store } = fixture();

    const result = await service.updateSelection(alice, connectionId, []);

    expect(result).toEqual({ connectionId, calendars: expectedCalendars([]) });
    expect(store.replaceSelection).toHaveBeenCalledWith(alice.userId, providerAccountId, [], expect.any(Date));
  });

  it('rejects unknown and shared calendar IDs without changing the selection', async () => {
    const { service, store } = fixture();

    for (const calendarIds of [['shared-calendar@group.calendar.google.com'], [primary.id, 'missing-calendar']]) {
      await expect(service.updateSelection(alice, connectionId, calendarIds)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(store.replaceSelection).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown or unowned connection before refreshing Google access', async () => {
    const { service, connections, googleTokens, calendarClient } = fixture();
    connections.findById.mockImplementation(async (userId: string, id: string) =>
      userId === alice.userId && id === connectionId ? connectionRecord() : undefined,
    );

    await expect(service.listCalendars(bob, connectionId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.updateSelection(bob, connectionId, [primary.id])).rejects.toBeInstanceOf(NotFoundException);
    expect(googleTokens.getAccessToken).not.toHaveBeenCalled();
    expect(calendarClient.listOwnedCalendars).not.toHaveBeenCalled();
  });

  it('requires an active connection with both Calendar scopes', async () => {
    const { service, connections, googleTokens } = fixture();
    connections.findById.mockResolvedValueOnce(connectionRecord({ status: 'needs_reauth' }));

    await expect(service.listCalendars(alice, connectionId)).rejects.toMatchObject({
      response: { code: 'NEEDS_REAUTH' },
    });
    expect(googleTokens.getAccessToken).not.toHaveBeenCalled();

    connections.findById.mockResolvedValueOnce(
      connectionRecord({
        scopes: ['openid', 'email', GOOGLE_CALENDAR_LIST_READONLY_SCOPE, GMAIL_READONLY_SCOPE],
      }),
    );
    await expect(service.updateSelection(alice, connectionId, [primary.id])).rejects.toBeInstanceOf(ConflictException);
    expect(googleTokens.getAccessToken).not.toHaveBeenCalled();
  });

  it('maps invalid Google grants to NEEDS_REAUTH and other token failures to 503', async () => {
    const { service, googleTokens, calendarClient } = fixture();
    googleTokens.getAccessToken.mockRejectedValueOnce(new ConnectionNeedsReauthError());

    await expect(service.listCalendars(alice, connectionId)).rejects.toMatchObject({
      response: { code: 'NEEDS_REAUTH' },
    });
    expect(calendarClient.listOwnedCalendars).not.toHaveBeenCalled();

    googleTokens.getAccessToken.mockRejectedValueOnce(new Error('Google down'));
    await expect(service.listCalendars(alice, connectionId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(calendarClient.listOwnedCalendars).not.toHaveBeenCalled();
  });

  it('maps Calendar API failures to 503 without updating selection', async () => {
    const { service, calendarClient, store } = fixture();
    calendarClient.listOwnedCalendars.mockRejectedValueOnce(new CalendarApiError('Calendar down', 503));

    await expect(service.listCalendars(alice, connectionId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(store.initializeSelection).not.toHaveBeenCalled();
    expect(store.replaceSelection).not.toHaveBeenCalled();

    calendarClient.listOwnedCalendars.mockRejectedValueOnce(new CalendarApiError('Calendar down', 503));
    await expect(service.updateSelection(alice, connectionId, [primary.id])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(store.replaceSelection).not.toHaveBeenCalled();
  });
});
