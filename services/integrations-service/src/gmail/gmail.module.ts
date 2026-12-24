import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { EmailMemoryExtractor } from './email-memory-extractor.service';
import { GmailClient } from './gmail.client';

@Module({
  imports: [LlmModule],
  providers: [GmailClient, EmailMemoryExtractor],
  exports: [GmailClient, EmailMemoryExtractor],
})
export class GmailModule {}
