import type { UpdateCalendarSelectionRequest } from '@second-memory/shared-types';
import { IsArray, IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class CalendarConnectionQueryDto {
  @IsUUID()
  connectionId!: string;
}

export class UpdateCalendarSelectionDto implements UpdateCalendarSelectionRequest {
  @IsUUID()
  connectionId!: string;

  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1024, { each: true })
  calendarIds!: string[];
}
