import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { RequestContext } from '@second-memory/shared-types';
import type { ConnectionRecord } from '../connections/connection-record';
import { ConnectionsStore } from '../connections/connections-store';
import { hasGoogleIntegrationScopes } from '../connections/google-oauth.client';
import { ConnectionNeedsReauthError, GoogleTokenService } from '../connections/google-token.service';

export interface CalendarGoogleAccess {
  connection: ConnectionRecord;
  accessToken: string;
}

@Injectable()
export class CalendarGoogleAccessService {
  private readonly logger = new Logger(CalendarGoogleAccessService.name);

  constructor(
    private readonly connections: ConnectionsStore,
    private readonly googleTokens: GoogleTokenService,
  ) {}

  async authorize(context: RequestContext, connectionId: string): Promise<CalendarGoogleAccess> {
    const connection = await this.connections.findById(context.userId, connectionId);
    if (!connection || connection.provider !== 'google') {
      throw new NotFoundException('Connection not found');
    }
    if (!hasGoogleIntegrationScopes(connection.scopes, 'calendar')) {
      throw calendarNotConnected();
    }
    if (connection.status !== 'active') {
      throw calendarNeedsReauth();
    }

    try {
      return { connection, accessToken: await this.googleTokens.getAccessToken(connection) };
    } catch (error) {
      if (error instanceof ConnectionNeedsReauthError) throw calendarNeedsReauth();
      this.logger.warn(`Calendar token refresh failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
      throw new ServiceUnavailableException('Google Calendar unavailable');
    }
  }
}

export function calendarNeedsReauth(): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'NEEDS_REAUTH',
    message: 'Google connection needs to be reconnected',
  });
}

export function calendarNotConnected(): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'INTEGRATION_NOT_CONNECTED',
    message: 'Google Calendar is not connected for this account',
  });
}
