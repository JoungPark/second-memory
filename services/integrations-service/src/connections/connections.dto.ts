import type { StartConnectionRequest } from '@second-memory/shared-types';
import { IsOptional, IsUUID } from 'class-validator';

export class StartConnectionDto implements StartConnectionRequest {
  @IsOptional()
  @IsUUID()
  connectionId?: string;
}
