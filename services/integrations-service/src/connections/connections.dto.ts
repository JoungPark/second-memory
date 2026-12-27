import { GOOGLE_INTEGRATIONS, type GoogleIntegration, type StartConnectionRequest } from '@second-memory/shared-types';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

export class StartConnectionDto implements StartConnectionRequest {
  @IsOptional()
  @IsUUID()
  connectionId?: string;

  @IsOptional()
  @IsIn(GOOGLE_INTEGRATIONS)
  integration?: GoogleIntegration;
}
