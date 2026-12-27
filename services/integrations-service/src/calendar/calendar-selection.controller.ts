import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CalendarListResponse, RequestContext } from '@second-memory/shared-types';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { CalendarConnectionQueryDto, UpdateCalendarSelectionDto } from './calendar-selection.dto';
import { CalendarSelectionService } from './calendar-selection.service';

@ApiTags('calendar')
@ApiBearerAuth('firebase')
@Controller('v1/integrations/calendar')
export class CalendarSelectionController {
  constructor(private readonly calendarSelectionService: CalendarSelectionService) {}

  @Get('calendars')
  @UseGuards(UserServiceAuthGuard)
  @ApiOperation({ summary: 'List selectable Google calendars and their selection state' })
  listCalendars(
    @ReqContext() context: RequestContext,
    @Query() query: CalendarConnectionQueryDto,
  ): Promise<CalendarListResponse> {
    return this.calendarSelectionService.listCalendars(context, query.connectionId);
  }

  @Put('selection')
  @UseGuards(UserServiceAuthGuard)
  @ApiOperation({ summary: 'Replace the selected Google calendars for a connection' })
  updateSelection(
    @ReqContext() context: RequestContext,
    @Body() body: UpdateCalendarSelectionDto,
  ): Promise<CalendarListResponse> {
    return this.calendarSelectionService.updateSelection(context, body.connectionId, body.calendarIds);
  }
}
