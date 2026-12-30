import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { OAuthProblem, sendOAuthError } from '../shared/oauth-errors';
import { OAuthTokenService } from './oauth-token.service';

@ApiTags('oauth')
@Controller()
export class OAuthTokenController {
  constructor(private readonly tokens: OAuthTokenService) {}

  @Post('oauth/token')
  @ApiOperation({ summary: 'Exchange an authorization code or refresh token' })
  async token(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const result = await this.tokens.issueToken({
        headers: req.headers,
        method: req.method,
        query: req.query,
        body: req.body,
      });
      res.set(result.headers).status(result.status).json(result.body);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  @Post('oauth/revoke')
  @ApiOperation({ summary: 'Revoke an access or refresh token' })
  async revoke(@Body() body: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      if (!req.is('application/x-www-form-urlencoded')) {
        throw new OAuthProblem('invalid_request', 'Content-Type must be application/x-www-form-urlencoded');
      }
      await this.tokens.revokeToken(body);
      res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).status(200).end();
    } catch (error) {
      sendOAuthError(res, error);
    }
  }
}
