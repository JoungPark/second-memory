export interface SelectableCalendar {
  id: string;
  summary: string;
  timeZone: string;
  primary: boolean;
  selected: boolean;
}

export interface CalendarListResponse {
  connectionId: string;
  calendars: SelectableCalendar[];
}

export interface UpdateCalendarSelectionRequest {
  connectionId: string;
  calendarIds: string[];
}

export interface CalendarSyncRequest {
  connectionId: string;
}

export type CalendarSyncCalendarStatus = 'completed' | 'remaining' | 'failed';

export interface CapturedCalendarMemory {
  memoryId: string;
  title: string;
  startAt: string;
  preview: string;
  sourceUrl: string;
}

export interface CalendarSyncCalendarResult {
  calendarId: string;
  summary: string;
  status: CalendarSyncCalendarStatus;
  created: number;
  updated: number;
  removed: number;
  unchanged: number;
  remaining: number;
  captured: CapturedCalendarMemory[];
}

export interface CalendarSyncResponse {
  connectionId: string;
  calendars: CalendarSyncCalendarResult[];
}
