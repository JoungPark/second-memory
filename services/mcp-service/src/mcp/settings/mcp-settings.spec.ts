import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_LOCAL_MCP_RESOURCE_URL,
  DEFAULT_LOCAL_MEMORY_SERVICE_URL,
  DEFAULT_LOCAL_OAUTH_ISSUER_URL,
  DEFAULT_LOCAL_OAUTH_SERVICE_URL,
} from '../../config/configuration';
import { McpSettings } from './mcp-settings';

function createSettings(overrides: Record<string, string> = {}, lambdaWeb = true): McpSettings {
  return new McpSettings(
    new ConfigService({
      lambdaWeb,
      mcp: {
        resourceUrl: 'https://mcp.example.test/mcp',
        issuerUrl: 'https://oauth.example.test',
        oauthServiceUrl: 'https://oauth-internal.example.test',
        memoryServiceUrl: 'https://memory-internal.example.test',
        ...overrides,
      },
    }),
  );
}

describe('McpSettings', () => {
  it('accepts production metadata inputs and derives the metadata URL', () => {
    const settings = createSettings();
    expect(settings.resourceUrl).toBe('https://mcp.example.test/mcp');
    expect(settings.issuerUrl).toBe('https://oauth.example.test');
    expect(settings.oauthServiceUrl).toBe('https://oauth-internal.example.test');
    expect(settings.memoryServiceUrl).toBe('https://memory-internal.example.test');
    expect(settings.resourceMetadataUrl).toBe('https://mcp.example.test/.well-known/oauth-protected-resource/mcp');
  });

  it('accepts local HTTP defaults outside Lambda Web', () => {
    const settings = createSettings(
      {
        resourceUrl: DEFAULT_LOCAL_MCP_RESOURCE_URL,
        issuerUrl: DEFAULT_LOCAL_OAUTH_ISSUER_URL,
        oauthServiceUrl: DEFAULT_LOCAL_OAUTH_SERVICE_URL,
        memoryServiceUrl: DEFAULT_LOCAL_MEMORY_SERVICE_URL,
      },
      false,
    );
    expect(settings.resourceUrl).toBe(DEFAULT_LOCAL_MCP_RESOURCE_URL);
    expect(settings.resourceMetadataUrl).toBe('http://127.0.0.1:3006/.well-known/oauth-protected-resource/mcp');
  });

  it.each([
    'https://mcp.example.test',
    'https://mcp.example.test/',
    'https://mcp.example.test/mcp/',
    'https://mcp.example.test/mcp?mode=test',
    'https://mcp.example.test/mcp#section',
  ])('rejects non-canonical MCP resource URI %s', (resourceUrl) => {
    expect(() => createSettings({ resourceUrl })).toThrow(
      'MCP_RESOURCE_URL must be an exact HTTPS URL with the /mcp path and no trailing slash, query, or fragment',
    );
  });

  it('rejects insecure and non-origin issuer and OAuth Service URLs in Lambda Web', () => {
    expect(() => createSettings({ issuerUrl: 'http://oauth.example.test' })).toThrow(
      'OAUTH_ISSUER_URL must be an exact HTTPS origin without a path, query, or fragment',
    );
    expect(() => createSettings({ oauthServiceUrl: 'https://oauth-internal.example.test/' })).toThrow(
      'INTERNAL_OAUTH_SERVICE_URL must be an exact HTTPS origin without a path, query, or fragment',
    );
    expect(() => createSettings({ memoryServiceUrl: 'http://memory-internal.example.test' })).toThrow(
      'INTERNAL_MEMORY_SERVICE_URL must be an exact HTTPS origin without a path, query, or fragment',
    );
  });
});
