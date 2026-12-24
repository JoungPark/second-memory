import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { GmailSyncResponse, RequestContext } from '@second-memory/shared-types';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { GmailSyncDto } from './gmail-sync.dto';
import { GmailSyncService } from './gmail-sync.service';

@ApiTags('integrations')
@ApiBearerAuth('firebase')
@Controller('v1/integrations/gmail')
export class GmailSyncController {
  constructor(private readonly gmailSyncService: GmailSyncService) {}

  @Post('sync')
  @HttpCode(200)
  @UseGuards(UserServiceAuthGuard)
  @ApiOperation({ summary: 'Manually sync labelled Gmail messages into memories' })
  sync(@ReqContext() context: RequestContext, @Body() body: GmailSyncDto): Promise<GmailSyncResponse> {
    return this.gmailSyncService.sync(context, body.connectionId);
  }
}
