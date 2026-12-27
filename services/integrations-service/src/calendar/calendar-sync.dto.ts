import type { CalendarSyncRequest } from '@second-memory/shared-types';
import { IsUUID } from 'class-validator';

export class CalendarSyncDto implements CalendarSyncRequest {
  @IsUUID()
  connectionId!: string;
}
