import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CalendarSyncResponse, RequestContext } from '@second-memory/shared-types';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { CalendarSyncDto } from './calendar-sync.dto';
import { CalendarSyncService } from './calendar-sync.service';

@ApiTags('calendar')
@ApiBearerAuth('firebase')
@Controller('v1/integrations/calendar')
export class CalendarSyncController {
  constructor(private readonly calendarSyncService: CalendarSyncService) {}

  @Post('sync')
  @HttpCode(200)
  @UseGuards(UserServiceAuthGuard)
  @ApiOperation({ summary: 'Manually sync selected Google calendars into memories' })
  sync(@ReqContext() context: RequestContext, @Body() body: CalendarSyncDto): Promise<CalendarSyncResponse> {
    return this.calendarSyncService.sync(context, body.connectionId);
  }
}
