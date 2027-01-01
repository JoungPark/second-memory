import { Module } from '@nestjs/common';
import { InMemorySessionStore } from './in-memory-session-store';

@Module({
  providers: [InMemorySessionStore],
  exports: [InMemorySessionStore],
})
export class SessionsModule {}
