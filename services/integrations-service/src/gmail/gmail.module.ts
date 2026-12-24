import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { CaptureModule } from '../capture/capture.module';
import { ConnectionsModule } from '../connections/connections.module';
import { LlmModule } from '../llm/llm.module';
import { EmailMemoryExtractor } from './email-memory-extractor.service';
import { GmailClient } from './gmail.client';
import { GmailSyncController } from './gmail-sync.controller';
import { GmailSyncService } from './gmail-sync.service';
import { GmailSyncStore } from './gmail-sync-store';

@Module({
  imports: [UserServiceAuthModule, ConnectionsModule, LlmModule, CaptureModule],
  controllers: [GmailSyncController],
  providers: [
    GmailClient,
    EmailMemoryExtractor,
    {
      provide: GmailSyncStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new GmailSyncStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    GmailSyncService,
  ],
  exports: [GmailClient, EmailMemoryExtractor],
})
export class GmailModule {}
