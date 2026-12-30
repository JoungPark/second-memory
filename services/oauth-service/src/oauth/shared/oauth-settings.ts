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
    this.issuerUrl = requiredUrl(config, 'oauth.issuerUrl', 'OAUTH_ISSUER_URL').replace(/\/$/, '');
    this.mcpResourceUrl = requiredUrl(config, 'oauth.mcpResourceUrl', 'OAUTH_MCP_RESOURCE_URL');
    this.consentUrl = requiredUrl(config, 'oauth.consentUrl', 'OAUTH_CONSENT_URL');
    this.tableName = requiredValue(config, 'oauth.tableName', 'OAUTH_DATA_TABLE_NAME');
  }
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
