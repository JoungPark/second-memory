import type { OAuthConsentDecisionRequest } from '@second-memory/shared-types';
import { IsBoolean } from 'class-validator';

export class OAuthConsentDecisionDto implements OAuthConsentDecisionRequest {
  @IsBoolean()
  approve!: boolean;
}
