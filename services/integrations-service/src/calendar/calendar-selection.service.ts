import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { CalendarListResponse, RequestContext } from '@second-memory/shared-types';
import { CalendarClient, type GoogleCalendar } from './calendar.client';
import { CalendarGoogleAccessService } from './calendar-google-access.service';
import { DynamoCalendarSelectionStore, type CalendarSelectionInput } from './calendar-selection-store';

@Injectable()
export class CalendarSelectionService {
  private readonly logger = new Logger(CalendarSelectionService.name);

  constructor(
    private readonly googleAccess: CalendarGoogleAccessService,
    private readonly calendarClient: CalendarClient,
    private readonly selectionStore: DynamoCalendarSelectionStore,
  ) {}

  async listCalendars(context: RequestContext, connectionId: string): Promise<CalendarListResponse> {
    const { connection, accessToken } = await this.googleAccess.authorize(context, connectionId);
    const calendars = await this.fetchCalendars(accessToken);
    await this.initializeSelectionIfNeeded(context.userId, connection.providerAccountId, calendars);
    const selected = await this.selectionStore.listSelectedCalendars(context.userId, connection.providerAccountId);
    return toResponse(connectionId, calendars, new Set(selected.map((calendar) => calendar.calendarId)));
  }

  async updateSelection(
    context: RequestContext,
    connectionId: string,
    calendarIds: string[],
  ): Promise<CalendarListResponse> {
    const { connection, accessToken } = await this.googleAccess.authorize(context, connectionId);
    const calendars = await this.fetchCalendars(accessToken);

    const requestedIds = new Set(calendarIds);
    const selectedCalendars = calendars.filter((calendar) => requestedIds.has(calendar.id));
    if (selectedCalendars.length !== requestedIds.size) {
      throw new BadRequestException('One or more calendars are not available');
    }

    await this.selectionStore.replaceSelection(
      context.userId,
      connection.providerAccountId,
      selectedCalendars.map(toSelectionInput),
      new Date(),
    );
    return toResponse(connectionId, calendars, requestedIds);
  }

  private async fetchCalendars(accessToken: string): Promise<GoogleCalendar[]> {
    try {
      return await this.calendarClient.listOwnedCalendars(accessToken);
    } catch (error) {
      this.logger.warn(`Calendar list failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
      throw new ServiceUnavailableException('Google Calendar unavailable');
    }
  }

  private async initializeSelectionIfNeeded(
    userId: string,
    providerAccountId: string,
    calendars: GoogleCalendar[],
  ): Promise<void> {
    const state = await this.selectionStore.getSelectionState(userId, providerAccountId);
    if (state) return;

    const primary = calendars.find((calendar) => calendar.primary);
    if (primary) {
      await this.selectionStore.initializeSelection(userId, providerAccountId, toSelectionInput(primary), new Date());
      return;
    }
    await this.selectionStore.replaceSelection(userId, providerAccountId, [], new Date());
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

function toResponse(
  connectionId: string,
  calendars: GoogleCalendar[],
  selectedIds: ReadonlySet<string>,
): CalendarListResponse {
  return {
    connectionId,
    calendars: calendars.map((calendar) => ({
      id: calendar.id,
      summary: calendar.summary,
      timeZone: calendar.timeZone,
      primary: calendar.primary,
      selected: selectedIds.has(calendar.id),
    })),
  };
}
