import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAUTH_SCOPES } from './oauth.constants';

@Injectable()
export class OAuthSettings {
  readonly issuerUrl: string;
  readonly mcpResourceUrl: string;
  readonly consentUrl: string;
  readonly tableName: string;
  readonly scopes = OAUTH_SCOPES;

  constructor(config: ConfigService) {
    const allowHttp = config.get<boolean>('lambdaWeb') !== true;
    this.issuerUrl = requiredUrl(config, 'oauth.issuerUrl', 'OAUTH_ISSUER_URL').replace(/\/$/, '');
    this.mcpResourceUrl = requiredMcpResource(config, 'oauth.mcpResourceUrl', 'MCP_RESOURCE_URL', allowHttp);
    this.consentUrl = requiredUrl(config, 'oauth.consentUrl', 'OAUTH_CONSENT_URL');
    this.tableName = requiredValue(config, 'oauth.tableName', 'OAUTH_DATA_TABLE_NAME');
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

function requiredValue(config: ConfigService, key: string, name: string): string {
  const value = config.get<string>(key)?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function requiredUrl(config: ConfigService, key: string, name: string): string {
  const value = requiredValue(config, key, name);
  if (!URL.canParse(value)) throw new Error(`${name} must be a URL`);
  return value;
}
