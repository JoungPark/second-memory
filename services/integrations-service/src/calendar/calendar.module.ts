import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { ConnectionsModule } from '../connections/connections.module';
import { CalendarClient } from './calendar.client';
import { CalendarSelectionController } from './calendar-selection.controller';
import { CalendarSelectionService } from './calendar-selection.service';
import { DynamoCalendarSelectionStore } from './calendar-selection-store';

@Module({
  imports: [UserServiceAuthModule, ConnectionsModule],
  controllers: [CalendarSelectionController],
  providers: [
    CalendarClient,
    CalendarSelectionService,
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
