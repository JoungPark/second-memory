import { Controller, Delete, Get, HttpCode, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import type { OAuthGrantListResponse, RequestContext } from '@second-memory/shared-types';
import { OAuthGrantsService } from './oauth-grants.service';

@ApiTags('oauth')
@ApiBearerAuth('firebase')
@Controller('v1/oauth/grants')
@UseGuards(UserServiceAuthGuard)
export class OAuthGrantsController {
  constructor(private readonly grants: OAuthGrantsService) {}

  @Get()
  @ApiOperation({ summary: 'List active connected apps' })
  list(@ReqContext() context: RequestContext): Promise<OAuthGrantListResponse> {
    return this.grants.listGrants(context.userId);
  }

  @Delete(':grantId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke a connected app' })
  async revoke(@ReqContext() context: RequestContext, @Param('grantId') grantId: string): Promise<void> {
    const revoked = await this.grants.revokeGrant(context.userId, grantId);
    if (!revoked) throw new NotFoundException('Connected app not found');
  }
}
