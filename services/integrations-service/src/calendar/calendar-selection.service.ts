import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { CalendarListResponse, RequestContext } from '@second-memory/shared-types';
import type { ConnectionRecord } from '../connections/connection-record';
import { DynamoConnectionsStore } from '../connections/dynamo-connections-store';
import { hasGoogleIntegrationScopes } from '../connections/google-oauth.client';
import { ConnectionNeedsReauthError, GoogleTokenService } from '../connections/google-token.service';
import { CalendarClient, type GoogleCalendar } from './calendar.client';
import { DynamoCalendarSelectionStore, type CalendarSelectionInput } from './calendar-selection-store';

@Injectable()
export class CalendarSelectionService {
  private readonly logger = new Logger(CalendarSelectionService.name);

  constructor(
    private readonly connections: DynamoConnectionsStore,
    private readonly googleTokens: GoogleTokenService,
    private readonly calendarClient: CalendarClient,
    private readonly selectionStore: DynamoCalendarSelectionStore,
  ) {}

  async listCalendars(context: RequestContext, connectionId: string): Promise<CalendarListResponse> {
    const connection = await this.authorizeConnection(context, connectionId);
    const accessToken = await this.getAccessToken(connection);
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
    const connection = await this.authorizeConnection(context, connectionId);
    const accessToken = await this.getAccessToken(connection);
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

  private async authorizeConnection(context: RequestContext, connectionId: string): Promise<ConnectionRecord> {
    const connection = await this.connections.findById(context.userId, connectionId);
    if (!connection || connection.provider !== 'google') {
      throw new NotFoundException('Connection not found');
    }
    if (connection.status !== 'active' || !hasGoogleIntegrationScopes(connection.scopes, 'calendar')) {
      throw this.needsReauth();
    }
    return connection;
  }

  private async getAccessToken(connection: ConnectionRecord): Promise<string> {
    try {
      return await this.googleTokens.getAccessToken(connection);
    } catch (error) {
      if (error instanceof ConnectionNeedsReauthError) throw this.needsReauth();
      this.logger.warn(`Calendar token refresh failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
      throw new ServiceUnavailableException('Google Calendar unavailable');
    }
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

  private needsReauth(): ConflictException {
    return new ConflictException({
      statusCode: 409,
      code: 'NEEDS_REAUTH',
      message: 'Google connection needs to be reconnected',
    });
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
