import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { KMSClient } from '@aws-sdk/client-kms';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';
import { DynamoConnectionsStore } from './dynamo-connections-store';
import { DynamoStateStore } from './dynamo-state-store';
import { GoogleOAuthClient } from './google-oauth.client';
import { GoogleTokenService } from './google-token.service';
import { TokenCipher } from './token-cipher';
import { GmailClient } from '../gmail/gmail.client';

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
      provide: DynamoConnectionsStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new DynamoConnectionsStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: DynamoStateStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new DynamoStateStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: TokenCipher,
      useFactory: (config: ConfigService, client: KMSClient) =>
        new TokenCipher(client, config.getOrThrow<string>('integrations.googleTokenKmsKeyArn')),
      inject: [ConfigService, KMSClient],
    },
    ConnectionsService,
    GoogleTokenService,
    GmailClient,
  ],
  exports: [GoogleTokenService, GmailClient],
})
export class ConnectionsModule {}
