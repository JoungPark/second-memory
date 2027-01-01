import { Module } from '@nestjs/common';
import { InternalApiModule } from '@second-memory/nest-internal-api';
import { MemoryClient } from './memory.client';

@Module({
  imports: [InternalApiModule],
  providers: [MemoryClient],
  exports: [MemoryClient],
})
export class MemoryModule {}
