import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { CalendarSelectionStore } from '../calendar/calendar-selection-store';
import { CalendarSyncStore } from '../calendar/calendar-sync-store';
import { GmailSyncStore } from '../gmail/gmail-sync-store';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';
import { ConnectionsStore } from './connections-store';
import { OAuthStateStore } from './oauth-state-store';
import { GoogleOAuthClient } from './google-oauth.client';
import { GoogleTokenService } from './google-token.service';
import { TokenCipher } from './token-cipher';

@Module({
  imports: [UserServiceAuthModule],
  controllers: [ConnectionsController],
  providers: [
    {
      provide: DynamoDBClient,
      useFactory: () => new DynamoDBClient({ maxAttempts: 1 }),
    },
    {
      provide: KMSClient,
      useFactory: () => new KMSClient({ maxAttempts: 1 }),
    },
    {
      provide: GoogleOAuthClient,
      useFactory: (config: ConfigService) =>
        new GoogleOAuthClient({
          clientId: config.getOrThrow<string>('google.clientId'),
          clientSecret: config.getOrThrow<string>('google.clientSecret'),
          redirectUri: config.getOrThrow<string>('google.redirectUri'),
        }),
      inject: [ConfigService],
    },
    {
      provide: ConnectionsStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new ConnectionsStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: OAuthStateStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new OAuthStateStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: TokenCipher,
      useFactory: (config: ConfigService, client: KMSClient) =>
        new TokenCipher(client, config.getOrThrow<string>('integrations.googleTokenKmsKeyArn')),
      inject: [ConfigService, KMSClient],
    },
    {
      provide: CalendarSelectionStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new CalendarSelectionStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: GmailSyncStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new GmailSyncStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: CalendarSyncStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new CalendarSyncStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    ConnectionsService,
    GoogleTokenService,
  ],
  exports: [
    GoogleTokenService,
    ConnectionsStore,
    DynamoDBClient,
    CalendarSelectionStore,
    GmailSyncStore,
    CalendarSyncStore,
  ],
})
export class ConnectionsModule {}
