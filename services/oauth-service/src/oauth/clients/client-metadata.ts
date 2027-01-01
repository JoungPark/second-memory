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

export function parseRedirectUris(value: unknown): string[] {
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

export function parseClientName(value: unknown, redirectUris: string[]): string {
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

export function parseGrantTypeNames(value: unknown): string[] {
  if (value === undefined) return [...OAUTH_GRANTS];
  if (!Array.isArray(value) || value.length === 0 || value.some((grant) => typeof grant !== 'string')) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'grant_types must be a non-empty string array');
  }
  if (!value.includes('authorization_code')) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'grant_types must include authorization_code');
  }
  return value;
}

export function selectSupportedGrantTypes(grantTypes: readonly string[]): OAuthGrantType[] {
  return OAUTH_GRANTS.filter((grant) => grantTypes.includes(grant));
}

export function parseResponseTypes(value: unknown): string[] {
  if (value === undefined) return [...OAUTH_RESPONSE_TYPES];
  if (!Array.isArray(value) || value.length === 0 || value.some((type) => typeof type !== 'string')) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'response_types must be a non-empty string array');
  }
  if (!value.includes('code') || value.some((type) => !OAUTH_RESPONSE_TYPES.includes(type))) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'response_types must only contain code');
  }
  return [...OAUTH_RESPONSE_TYPES];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
