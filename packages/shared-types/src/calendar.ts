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
