import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class McpSettings {
  readonly resourceUrl: string;
  readonly issuerUrl: string;
  readonly oauthServiceUrl: string;
  readonly memoryServiceUrl: string;
  readonly resourceMetadataUrl: string;

  constructor(config: ConfigService) {
    const allowHttp = config.get<boolean>('lambdaWeb') !== true;
    this.resourceUrl = requiredMcpResource(config, 'mcp.resourceUrl', 'MCP_RESOURCE_URL', allowHttp);
    this.issuerUrl = requiredOrigin(config, 'mcp.issuerUrl', 'OAUTH_ISSUER_URL', allowHttp);
    this.oauthServiceUrl = requiredOrigin(config, 'mcp.oauthServiceUrl', 'INTERNAL_OAUTH_SERVICE_URL', allowHttp);
    this.memoryServiceUrl = requiredOrigin(config, 'mcp.memoryServiceUrl', 'INTERNAL_MEMORY_SERVICE_URL', allowHttp);
    this.resourceMetadataUrl = `${new URL(this.resourceUrl).origin}/.well-known/oauth-protected-resource/mcp`;
  }
}

function requiredMcpResource(config: ConfigService, key: string, name: string, allowHttp: boolean): string {
  const value = requiredValue(config, key, name);
  const url = URL.parse(value);
  const protocol = allowHttp ? 'HTTP or HTTPS' : 'HTTPS';
  if (
    !url ||
    (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/mcp' ||
    url.search ||
    url.hash ||
    `${url.origin}${url.pathname}` !== value
  ) {
    throw new Error(
      `${name} must be an exact ${protocol} URL with the /mcp path and no trailing slash, query, or fragment`,
    );
  }
  return value;
}

function requiredOrigin(config: ConfigService, key: string, name: string, allowHttp: boolean): string {
  const value = requiredValue(config, key, name);
  const url = URL.parse(value);
  const protocol = allowHttp ? 'HTTP or HTTPS' : 'HTTPS';
  if (
    !url ||
    (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.origin !== value
  ) {
    throw new Error(`${name} must be an exact ${protocol} origin without a path, query, or fragment`);
  }
  return value;
}

function requiredValue(config: ConfigService, key: string, name: string): string {
  const value = config.get<string>(key)?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}
