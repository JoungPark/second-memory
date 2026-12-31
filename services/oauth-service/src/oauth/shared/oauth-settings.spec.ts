import { ConfigService } from '@nestjs/config';
import configuration, { DEFAULT_LOCAL_MCP_RESOURCE_URL } from '../../config/configuration';
import { OAuthSettings } from './oauth-settings';

function createSettings(mcpResourceUrl: string, lambdaWeb = true): OAuthSettings {
  return new OAuthSettings(
    new ConfigService({
      lambdaWeb,
      oauth: {
        issuerUrl: 'https://oauth.example.test',
        mcpResourceUrl,
        consentUrl: 'https://app.example.test/oauth/consent',
        tableName: 'oauth-data',
      },
    }),
  );
}

describe('OAuthSettings', () => {
  it('accepts an exact HTTPS MCP resource URI with the /mcp path', () => {
    expect(createSettings('https://mcp.example.test/mcp').mcpResourceUrl).toBe('https://mcp.example.test/mcp');
  });

  it('accepts a local HTTP MCP resource URI outside Lambda Web', () => {
    expect(createSettings(DEFAULT_LOCAL_MCP_RESOURCE_URL, false).mcpResourceUrl).toBe(DEFAULT_LOCAL_MCP_RESOURCE_URL);
  });

  it.each([
    'https://mcp.example.test',
    'https://mcp.example.test/',
    'https://mcp.example.test/mcp/',
    'https://mcp.example.test/other',
    'https://mcp.example.test/mcp?mode=test',
    'https://mcp.example.test/mcp#section',
  ])('rejects non-canonical MCP resource URI %s', (resource) => {
    expect(() => createSettings(resource)).toThrow(
      'MCP_RESOURCE_URL must be an exact HTTPS URL with the /mcp path and no trailing slash, query, or fragment',
    );
  });

  it('rejects HTTP MCP resource URIs in Lambda Web', () => {
    expect(() => createSettings('http://mcp.example.test/mcp')).toThrow(
      'MCP_RESOURCE_URL must be an exact HTTPS URL with the /mcp path and no trailing slash, query, or fragment',
    );
  });

  it('reads MCP_RESOURCE_URL from the environment', () => {
    const environment = jest.replaceProperty(process, 'env', {
      ...process.env,
      AWS_LAMBDA_HTTP_ENDPOINT: '0.0.0.0:8080',
      MCP_RESOURCE_URL: 'https://mcp.example.test/mcp',
    });
    try {
      expect(configuration().oauth.mcpResourceUrl).toBe('https://mcp.example.test/mcp');
    } finally {
      environment.restore();
    }
  });
});
