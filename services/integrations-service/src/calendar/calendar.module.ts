import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { CaptureModule } from '../capture/capture.module';
import { ConnectionsModule } from '../connections/connections.module';
import { CalendarClient } from './calendar.client';
import { CalendarGoogleAccessService } from './calendar-google-access.service';
import { CalendarSelectionController } from './calendar-selection.controller';
import { CalendarSelectionService } from './calendar-selection.service';
import { DynamoCalendarSelectionStore } from './calendar-selection-store';
import { CalendarSyncController } from './calendar-sync.controller';
import { CalendarSyncService } from './calendar-sync.service';
import { DynamoCalendarSyncStore } from './calendar-sync-store';

@Module({
  imports: [UserServiceAuthModule, ConnectionsModule, CaptureModule],
  controllers: [CalendarSelectionController, CalendarSyncController],
  providers: [
    CalendarClient,
    CalendarGoogleAccessService,
    CalendarSelectionService,
    CalendarSyncService,
    {
      provide: DynamoCalendarSyncStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new DynamoCalendarSyncStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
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
