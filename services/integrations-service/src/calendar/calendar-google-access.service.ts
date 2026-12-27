import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { RequestContext } from '@second-memory/shared-types';
import type { ConnectionRecord } from '../connections/connection-record';
import { DynamoConnectionsStore } from '../connections/dynamo-connections-store';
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
    private readonly connections: DynamoConnectionsStore,
    private readonly googleTokens: GoogleTokenService,
  ) {}

  async authorize(context: RequestContext, connectionId: string): Promise<CalendarGoogleAccess> {
    const connection = await this.connections.findById(context.userId, connectionId);
    if (!connection || connection.provider !== 'google') {
      throw new NotFoundException('Connection not found');
    }
    if (connection.status !== 'active' || !hasGoogleIntegrationScopes(connection.scopes, 'calendar')) {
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
