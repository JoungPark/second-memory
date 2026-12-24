import type { ResolveIdentityRequest } from '@second-memory/shared-types';
import { IsNotEmpty, IsString } from 'class-validator';

export class ResolveIdentityDto implements ResolveIdentityRequest {
  @IsString()
  @IsNotEmpty()
  idToken!: string;
}
