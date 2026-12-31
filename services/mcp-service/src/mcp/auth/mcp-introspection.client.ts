import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { OAuthIntrospectionResponse } from '@second-memory/shared-types';
import { InternalApiClient, InternalApiResponseError } from '@second-memory/nest-internal-api';
import { McpSettings } from '../settings/mcp-settings';

const INTROSPECTION_TIMEOUT_MS = 4_000;

@Injectable()
export class McpIntrospectionClient {
  private readonly url: string;

  constructor(
    private readonly internalApi: InternalApiClient,
    settings: McpSettings,
  ) {
    this.url = `${settings.oauthServiceUrl}/internal/v1/oauth/introspect`;
  }

  async introspect(token: string): Promise<OAuthIntrospectionResponse> {
    try {
      return await this.internalApi.post<OAuthIntrospectionResponse>(this.url, { token }, INTROSPECTION_TIMEOUT_MS);
    } catch (error) {
      if (error instanceof InternalApiResponseError && error.status === 400) return { active: false };
      throw new ServiceUnavailableException('Authorization unavailable');
    }
  }
}
