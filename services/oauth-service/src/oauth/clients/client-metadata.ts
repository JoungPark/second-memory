import type { OAuthClient } from '../shared/oauth-client';
import {
  MAX_CLIENT_NAME_LENGTH,
  MAX_REDIRECT_URIS,
  OAUTH_GRANTS,
  OAUTH_RESPONSE_TYPES,
  type OAuthGrantType,
} from '../shared/oauth.constants';
import { ClientRegistrationProblem } from '../shared/oauth-errors';
import { isValidRedirectUri } from './redirect-uri';

export interface ClientMetadataInput {
  clientName: string;
  redirectUris: string[];
  grantTypes: OAuthGrantType[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none';
}

export function isCimdClientId(clientId: string): boolean {
  if (!URL.canParse(clientId)) return false;
  const url = new URL(clientId);
  return url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.href === clientId;
}

export function parseCimdMetadata(clientId: string, value: unknown): OAuthClient {
  if (!isRecord(value)) throw new Error('Client metadata must be a JSON object');
  if (value.client_id !== clientId) throw new Error('Client metadata client_id mismatch');
  const metadata = parseClientMetadataFields(value);
  return { ...metadata, clientId, source: 'cimd' };
}

export function parseDcrMetadata(value: unknown): ClientMetadataInput {
  if (!isRecord(value)) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'Client metadata must be a JSON object');
  }
  return parseClientMetadataFields(value);
}

function parseClientMetadataFields(value: Record<string, unknown>): ClientMetadataInput {
  const redirectUris = parseRedirectUris(value.redirect_uris);
  const clientName = parseClientName(value.client_name, redirectUris);
  const tokenEndpointAuthMethod = parseTokenEndpointAuthMethod(value.token_endpoint_auth_method);
  const grantTypes = parseGrantTypes(value.grant_types);
  const responseTypes = parseResponseTypes(value.response_types);
  return {
    clientName,
    redirectUris,
    grantTypes,
    responseTypes,
    tokenEndpointAuthMethod,
  };
}

function parseRedirectUris(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_REDIRECT_URIS) {
    throw new ClientRegistrationProblem(
      'invalid_redirect_uri',
      `redirect_uris must contain between 1 and ${MAX_REDIRECT_URIS} URIs`,
    );
  }
  const uris: string[] = [];
  for (const entry of value) {
    if (!isValidRedirectUri(entry)) {
      throw new ClientRegistrationProblem('invalid_redirect_uri', 'redirect_uris contains an invalid URI');
    }
    if (uris.includes(entry)) {
      throw new ClientRegistrationProblem('invalid_redirect_uri', 'redirect_uris contains a duplicate URI');
    }
    uris.push(entry);
  }
  return uris;
}

function parseClientName(value: unknown, redirectUris: string[]): string {
  if (value === undefined) return new URL(redirectUris[0]).hostname;
  if (typeof value !== 'string') {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'client_name must be a string');
  }
  const name = value.trim();
  if (name.length === 0 || name.length > MAX_CLIENT_NAME_LENGTH) {
    throw new ClientRegistrationProblem(
      'invalid_client_metadata',
      `client_name must be between 1 and ${MAX_CLIENT_NAME_LENGTH} characters`,
    );
  }
  return name;
}

function parseTokenEndpointAuthMethod(value: unknown): 'none' {
  if (value === undefined || value === 'none') return 'none';
  throw new ClientRegistrationProblem(
    'invalid_client_metadata',
    'Only public clients with token_endpoint_auth_method "none" are supported',
  );
}

function parseGrantTypes(value: unknown): OAuthGrantType[] {
  if (value === undefined) return [...OAUTH_GRANTS];
  if (!Array.isArray(value) || value.length === 0 || value.some((grant) => typeof grant !== 'string')) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'grant_types must be a non-empty string array');
  }
  if (!value.includes('authorization_code')) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'grant_types must include authorization_code');
  }
  if (value.some((grant) => !OAUTH_GRANTS.includes(grant as OAuthGrantType))) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'grant_types contains an unsupported grant');
  }
  return OAUTH_GRANTS.filter((grant) => value.includes(grant));
}

function parseResponseTypes(value: unknown): string[] {
  if (value === undefined) return [...OAUTH_RESPONSE_TYPES];
  if (!Array.isArray(value) || value.length === 0 || value.some((type) => typeof type !== 'string')) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'response_types must be a non-empty string array');
  }
  if (!value.includes('code') || value.some((type) => !OAUTH_RESPONSE_TYPES.includes(type))) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'response_types must only contain code');
  }
  return [...OAUTH_RESPONSE_TYPES];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
