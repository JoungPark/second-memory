import { Injectable } from '@nestjs/common';
import { McpIntrospectionClient } from './mcp-introspection.client';
import { McpSettings } from '../settings/mcp-settings';
import { McpAuthenticationError, type McpAuthContext } from './mcp-auth.types';

@Injectable()
export class McpAuthService {
  constructor(
    private readonly introspection: McpIntrospectionClient,
    private readonly settings: McpSettings,
  ) {}

  async authenticate(token: string): Promise<McpAuthContext> {
    const result = await this.introspection.introspect(token);
    if (!result.active || result.resource !== this.settings.resourceUrl) {
      throw new McpAuthenticationError('Invalid access token');
    }
    return {
      userId: result.userId,
      tenantId: result.tenantId,
      clientId: result.clientId,
      scopes: result.scopes,
      resource: result.resource,
      expiresAt: result.expiresAt,
    };
  }
}
