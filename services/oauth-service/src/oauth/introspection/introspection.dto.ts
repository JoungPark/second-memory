import type { OAuthIntrospectionRequest } from '@second-memory/shared-types';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class OAuthIntrospectionDto implements OAuthIntrospectionRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2_048)
  token!: string;
}
