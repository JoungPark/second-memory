import { Controller, Get } from '@nestjs/common';
import { OAUTH_SCOPES } from '@second-memory/shared-types';
import { McpSettings } from '../settings/mcp-settings';

@Controller()
export class McpMetadataController {
  constructor(private readonly settings: McpSettings) {}

  @Get(['.well-known/oauth-protected-resource/mcp', '.well-known/oauth-protected-resource'])
  metadata() {
    return {
      resource: this.settings.resourceUrl,
      authorization_servers: [this.settings.issuerUrl],
      scopes_supported: [...OAUTH_SCOPES],
      bearer_methods_supported: ['header'],
    };
  }
}
