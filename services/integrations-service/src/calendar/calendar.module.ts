import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConnectionsModule } from '../connections/connections.module';
import { CalendarClient } from './calendar.client';
import { DynamoCalendarSelectionStore } from './calendar-selection-store';

@Module({
  imports: [ConnectionsModule],
  providers: [
    CalendarClient,
    {
      provide: DynamoCalendarSelectionStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new DynamoCalendarSelectionStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
  ],
  exports: [CalendarClient, DynamoCalendarSelectionStore],
})
export class CalendarModule {}
