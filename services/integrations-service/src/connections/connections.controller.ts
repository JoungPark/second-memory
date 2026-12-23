import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ListConnectionsResponse, RequestContext, StartConnectionResponse } from '@second-memory/shared-types';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import type { Response } from 'express';
import { StartConnectionDto } from './connections.dto';
import { ConnectionsService } from './connections.service';

function singleQueryValue(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

@ApiTags('connections')
@Controller('v1/connections')
export class ConnectionsController {
  constructor(private readonly connectionsService: ConnectionsService) {}

  @Post('google/start')
  @HttpCode(200)
  @UseGuards(UserServiceAuthGuard)
  @ApiBearerAuth('firebase')
  @ApiOperation({ summary: 'Start Google OAuth linking or reconnecting' })
  start(@ReqContext() context: RequestContext, @Body() body: StartConnectionDto): Promise<StartConnectionResponse> {
    return this.connectionsService.start(context, body);
  }

  @Get('google/callback')
  @ApiOperation({ summary: 'Google OAuth callback' })
  async googleCallback(
    @Query('code') code: string | string[] | undefined,
    @Query('state') state: string | string[] | undefined,
    @Query('error') error: string | string[] | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const outcome = await this.connectionsService.handleCallback({
      code: singleQueryValue(code),
      state: singleQueryValue(state),
      error: singleQueryValue(error),
    });
    response.redirect(302, outcome.redirectUrl);
  }

  @Get()
  @UseGuards(UserServiceAuthGuard)
  @ApiBearerAuth('firebase')
  @ApiOperation({ summary: 'List linked connections' })
  list(@ReqContext() context: RequestContext): Promise<ListConnectionsResponse> {
    return this.connectionsService.list(context);
  }

  @Delete(':connectionId')
  @HttpCode(204)
  @UseGuards(UserServiceAuthGuard)
  @ApiBearerAuth('firebase')
  @ApiOperation({ summary: 'Disconnect a linked connection' })
  remove(@ReqContext() context: RequestContext, @Param('connectionId') connectionId: string): Promise<void> {
    return this.connectionsService.remove(context, connectionId);
  }
}
