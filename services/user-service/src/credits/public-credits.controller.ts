import { Controller, Get, Header, Headers, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CreditsBalance } from '@second-memory/shared-types';
import { FirebaseAuthService } from '../identity/firebase-auth.service';
import { CreditsService } from './credits.service';

@ApiTags('credits')
@ApiBearerAuth('firebase')
@Controller('v1/credits')
export class PublicCreditsController {
  constructor(
    private readonly auth: FirebaseAuthService,
    private readonly credits: CreditsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read credit balances' })
  async balance(@Headers('authorization') authorization?: string): Promise<CreditsBalance> {
    const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('Firebase bearer token required');

    const account = await this.auth.resolveIdentity(token).catch((error: unknown) => {
      if (error instanceof UnauthorizedException) throw error;
      throw new ServiceUnavailableException('Identity resolution unavailable');
    });
    return this.credits.balance(account);
  }
}
