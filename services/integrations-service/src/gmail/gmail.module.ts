import { Module } from '@nestjs/common';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { CaptureModule } from '../capture/capture.module';
import { ConnectionsModule } from '../connections/connections.module';
import { LlmModule } from '../llm/llm.module';
import { EmailMemoryExtractor } from './email-memory-extractor.service';
import { GmailClient } from './gmail.client';
import { GmailSyncController } from './gmail-sync.controller';
import { GmailSyncService } from './gmail-sync.service';

@Module({
  imports: [UserServiceAuthModule, ConnectionsModule, LlmModule, CaptureModule],
  controllers: [GmailSyncController],
  providers: [GmailClient, EmailMemoryExtractor, GmailSyncService],
  exports: [GmailClient, EmailMemoryExtractor],
})
export class GmailModule {}
