import { Module } from '@nestjs/common';
import { UserServiceAuthModule } from '@second-memory/nest-auth';
import { CaptureModule } from '../capture/capture.module';
import { ConnectionsModule } from '../connections/connections.module';
import { CalendarClient } from './calendar.client';
import { CalendarGoogleAccessService } from './calendar-google-access.service';
import { CalendarSelectionController } from './calendar-selection.controller';
import { CalendarSelectionService } from './calendar-selection.service';
import { CalendarSyncController } from './calendar-sync.controller';
import { CalendarSyncService } from './calendar-sync.service';

@Module({
  imports: [UserServiceAuthModule, ConnectionsModule, CaptureModule],
  controllers: [CalendarSelectionController, CalendarSyncController],
  providers: [CalendarClient, CalendarGoogleAccessService, CalendarSelectionService, CalendarSyncService],
  exports: [CalendarClient, CalendarSelectionService],
})
export class CalendarModule {}
