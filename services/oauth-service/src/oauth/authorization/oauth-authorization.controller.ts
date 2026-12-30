import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { sendOAuthError } from '../shared/oauth-errors';
import { OAuthAuthorizationService } from './oauth-authorization.service';

@ApiTags('oauth')
@Controller()
export class OAuthAuthorizationController {
  constructor(private readonly authorizations: OAuthAuthorizationService) {}

  @Get('oauth/authorize')
  @ApiOperation({ summary: 'Start an authorization code request with PKCE' })
  async authorize(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    try {
      const { redirectUrl } = await this.authorizations.createAuthorizationRequest(query);
      res.set('Cache-Control', 'no-store').redirect(302, redirectUrl);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }
}
