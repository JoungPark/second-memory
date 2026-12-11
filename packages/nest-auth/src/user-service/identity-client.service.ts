import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalApiClient, InternalApiResponseError, userServiceBaseUrl } from '@second-memory/nest-internal-api';
import type { ResolveIdentityRequest, ResolveIdentityResponse } from '@second-memory/shared-types';

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
}

@Injectable()
export class IdentityClientService {
  private readonly resolveUrl: string;

  constructor(
    config: ConfigService,
    private readonly internalApi: InternalApiClient,
  ) {
    this.resolveUrl = userServiceBaseUrl(config) + '/internal/v1/auth/resolve';
  }

  async resolveIdentity(request: ResolveIdentityRequest): Promise<ResolveIdentityResponse> {
    try {
      const identity = await this.internalApi.post<Partial<ResolveIdentityResponse> | null>(
        this.resolveUrl,
        request,
        8_000,
      );
      if (identity && isUuid(identity.userId) && isUuid(identity.tenantId)) {
        return { userId: identity.userId, tenantId: identity.tenantId };
      }
    } catch (error) {
      if (error instanceof InternalApiResponseError && error.status === 401) {
        throw new UnauthorizedException('Invalid or expired Firebase ID token');
      }
    }
    throw new ServiceUnavailableException('User service unavailable');
  }
}
