import { Body, Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import type { OAuthConsentDecisionResponse, OAuthConsentDetails, RequestContext } from '@second-memory/shared-types';
import type { Response } from 'express';
import { sendOAuthError } from '../shared/oauth-errors';
import { OAuthConsentDecisionDto } from './consent.dto';
import { OAuthConsentService } from './oauth-consent.service';

@ApiTags('oauth')
@ApiBearerAuth('firebase')
@Controller('v1/oauth/authorizations')
@UseGuards(UserServiceAuthGuard)
export class OAuthAuthorizationConsentController {
  constructor(private readonly consent: OAuthConsentService) {}

  @Get(':requestId')
  @ApiOperation({ summary: 'Get pending consent request details' })
  async details(@Param('requestId') requestId: string, @Res() res: Response): Promise<void> {
    try {
      const details: OAuthConsentDetails = await this.consent.getConsentDetails(requestId);
      res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).status(200).json(details);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  @Post(':requestId/decision')
  @ApiOperation({ summary: 'Approve or deny a pending consent request' })
  async decide(
    @Param('requestId') requestId: string,
    @Body() body: OAuthConsentDecisionDto,
    @ReqContext() context: RequestContext,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result: OAuthConsentDecisionResponse = body.approve
        ? await this.consent.approvePendingRequest(requestId, context)
        : await this.consent.denyPendingRequest(requestId);
      res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).status(200).json(result);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }
}
