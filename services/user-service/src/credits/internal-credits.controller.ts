import { BadRequestException, Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { ChargeCreditResponse, RefundCreditResponse } from '@second-memory/shared-types';
import { isUUID } from 'class-validator';
import { ChargeCreditDto, RefundCreditDto } from './credits.dto';
import { CreditsService } from './credits.service';

function accountContext(tenantId: string, userId: string) {
  if (!isUUID(tenantId) || !isUUID(userId)) {
    throw new BadRequestException('Valid x-tenant-id and x-user-id headers are required');
  }
  return { tenantId, userId };
}

@ApiTags('internal')
@ApiSecurity('x-tenant-id')
@ApiSecurity('x-user-id')
@Controller('internal/v1/credits')
export class InternalCreditsController {
  constructor(private readonly credits: CreditsService) {}

  @Post('charge')
  @HttpCode(200)
  @ApiOperation({ summary: 'Charge credit' })
  charge(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() request: ChargeCreditDto,
  ): Promise<ChargeCreditResponse> {
    return this.credits.charge(accountContext(tenantId, userId), request);
  }

  @Post('refund')
  @HttpCode(200)
  @ApiOperation({ summary: 'Refund credit' })
  refund(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() request: RefundCreditDto,
  ): Promise<RefundCreditResponse> {
    return this.credits.refund(accountContext(tenantId, userId), request);
  }
}
