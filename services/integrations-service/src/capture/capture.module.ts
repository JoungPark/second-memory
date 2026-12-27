import { Module } from '@nestjs/common';
import { InternalApiModule } from '@second-memory/nest-internal-api';
import { IntegrationCreditsClient } from '../credits/integration-credits.client';
import { InternalMemoryClient } from '../memory/internal-memory.client';
import { MemoryCaptureService } from './memory-capture.service';

@Module({
  imports: [InternalApiModule],
  providers: [IntegrationCreditsClient, InternalMemoryClient, MemoryCaptureService],
  exports: [MemoryCaptureService, InternalMemoryClient],
})
export class CaptureModule {}
