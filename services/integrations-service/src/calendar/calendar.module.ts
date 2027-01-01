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
import { CalendarSelectionStore } from './calendar-selection-store';
import { CalendarSyncController } from './calendar-sync.controller';
import { CalendarSyncService } from './calendar-sync.service';
import { CalendarSyncStore } from './calendar-sync-store';

@Module({
  imports: [UserServiceAuthModule, ConnectionsModule, CaptureModule],
  controllers: [CalendarSelectionController, CalendarSyncController],
  providers: [
    CalendarClient,
    CalendarGoogleAccessService,
    CalendarSelectionService,
    CalendarSyncService,
    {
      provide: CalendarSyncStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new CalendarSyncStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
    {
      provide: CalendarSelectionStore,
      useFactory: (config: ConfigService, client: DynamoDBClient) =>
        new CalendarSelectionStore(client, config.getOrThrow<string>('integrations.tableName')),
      inject: [ConfigService, DynamoDBClient],
    },
  ],
  exports: [CalendarClient, CalendarSelectionStore],
})
export class CalendarModule {}
