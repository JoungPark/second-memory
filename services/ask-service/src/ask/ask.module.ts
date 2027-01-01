import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamicModule, Module } from '@nestjs/common';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { CreditsClientModule } from '@second-memory/nest-credits';
import { AskController } from './ask.controller';
import { AskService } from './ask.service';
import { OpenAiCompatibleService } from '../llm/openai-compatible.service';
import { MemoryModule } from '../memory/memory.module';
import { DynamoSessionStore } from '../sessions/dynamo-session-store';
import { SessionRepository } from '../sessions/session-repository';
import { InMemorySessionStore } from '../sessions/in-memory-session-store';

@Module({
  imports: [UserServiceAuthModule, CreditsClientModule, MemoryModule],
  controllers: [AskController],
  providers: [AskService, OpenAiCompatibleService],
})
export class AskModule {
  static forProfile(lambdaWeb: boolean): DynamicModule {
    return {
      module: AskModule,
      providers: [
        ...(lambdaWeb ? [{ provide: DynamoDBClient, useFactory: () => new DynamoDBClient({ maxAttempts: 1 }) }] : []),
        {
          provide: SessionRepository,
          useClass: lambdaWeb ? DynamoSessionStore : InMemorySessionStore,
        },
      ],
    };
  }
}
