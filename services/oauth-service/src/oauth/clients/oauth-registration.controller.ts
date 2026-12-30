import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { OAuthProblem, sendOAuthError } from '../shared/oauth-errors';
import { OAuthRegistrationService } from './oauth-registration.service';

@ApiTags('oauth')
@Controller()
export class OAuthRegistrationController {
  constructor(private readonly registrations: OAuthRegistrationService) {}

  @Post('oauth/register')
  @ApiOperation({ summary: 'Register a public client through Dynamic Client Registration' })
  async register(@Body() body: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      if (!req.is('application/json')) {
        throw new OAuthProblem('invalid_client_metadata', 'Content-Type must be application/json');
      }
      const client = await this.registrations.registerClient(body, readClientIp(req));
      res
        .set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' })
        .status(201)
        .json({
          client_id: client.clientId,
          client_id_issued_at: Math.floor(Date.parse(client.createdAt) / 1000),
          client_name: client.clientName,
          redirect_uris: client.redirectUris,
          grant_types: client.grantTypes,
          response_types: client.responseTypes,
          token_endpoint_auth_method: 'none',
        });
    } catch (error) {
      sendOAuthError(res, error);
    }
  }
}

function readClientIp(req: Request): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const firstForwarded = raw?.split(',')[0]?.trim();
  return firstForwarded || req.ip || req.socket.remoteAddress;
}
