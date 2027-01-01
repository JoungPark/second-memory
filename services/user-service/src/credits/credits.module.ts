import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreditsService } from './credits.service';
import { CreditsStore } from './credits-store';

@Module({
  providers: [
    CreditsService,
    {
      provide: CreditsStore,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const table = config.get<string>('USER_DATA_TABLE_NAME')?.trim();
        if (!table) throw new Error('USER_DATA_TABLE_NAME is required');
        return new CreditsStore(new DynamoDBClient({ maxAttempts: 2 }), table);
      },
    },
  ],
  exports: [CreditsService],
})
export class CreditsModule {}
