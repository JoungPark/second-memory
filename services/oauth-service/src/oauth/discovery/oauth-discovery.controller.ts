import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OAuthDiscoveryService } from './oauth-discovery.service';

@ApiTags('oauth')
@Controller()
export class OAuthDiscoveryController {
  constructor(private readonly discovery: OAuthDiscoveryService) {}

  @Get('.well-known/oauth-authorization-server')
  @ApiOperation({ summary: 'OAuth authorization server metadata' })
  metadata(@Res() res: Response): void {
    res.set('Cache-Control', 'public, max-age=300').json(this.discovery.discoveryMetadata());
  }
}
