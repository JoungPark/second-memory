import { Body, Controller, HttpCode, Post, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { ResolveIdentityResponse } from '@second-memory/shared-types';
import { FirebaseAuthService } from './firebase-auth.service';
import { ResolveIdentityDto } from './identity.dto';

@ApiTags('internal')
@ApiSecurity('x-tenant-id')
@ApiSecurity('x-user-id')
@Controller('internal/v1/auth')
export class InternalIdentityController {
  constructor(private readonly auth: FirebaseAuthService) {}

  @Post('resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Resolve Firebase identity' })
  async resolve(@Body() body: ResolveIdentityDto): Promise<ResolveIdentityResponse> {
    try {
      const { tenantId, userId } = await this.auth.resolveIdentity(body.idToken);
      return { tenantId, userId };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new ServiceUnavailableException('Identity resolution unavailable');
    }
  }
}
