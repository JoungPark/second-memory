import type { OAuthClient } from '../shared/oauth-client';
import { ClientRegistrationProblem } from '../shared/oauth-errors';
import {
  isRecord,
  parseClientName,
  parseGrantTypeNames,
  parseRedirectUris,
  parseResponseTypes,
  selectSupportedGrantTypes,
} from './client-metadata';

export function isCimdClientId(clientId: string): boolean {
  if (!URL.canParse(clientId)) return false;
  const url = new URL(clientId);
  return url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.href === clientId;
}

export function parseCimdMetadata(clientId: string, value: unknown): OAuthClient {
  if (!isRecord(value)) throw new Error('Client metadata must be a JSON object');
  if (value.client_id !== clientId) throw new Error('Client metadata client_id mismatch');
  const redirectUris = parseRedirectUris(value.redirect_uris);
  return {
    clientId,
    clientName: parseClientName(value.client_name, redirectUris),
    redirectUris,
    grantTypes: selectSupportedGrantTypes(parseGrantTypeNames(value.grant_types)),
    responseTypes: parseResponseTypes(value.response_types),
    tokenEndpointAuthMethod: parseCimdTokenEndpointAuthMethod(value),
    source: 'cimd',
  };
}

// CIMD clients may advertise several token endpoint methods. Select a method
// this service supports from the client's supported methods instead of
// treating the legacy singular preference as binding.
function parseCimdTokenEndpointAuthMethod(value: Record<string, unknown>): 'none' {
  const singular = value.token_endpoint_auth_method;
  const plural = value.token_endpoint_auth_methods_supported;
  if (singular !== undefined && typeof singular !== 'string') {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'token_endpoint_auth_method must be a string');
  }
  if (plural === undefined) return parseSingleTokenEndpointAuthMethod(singular);
  if (!Array.isArray(plural) || plural.length === 0 || plural.some((method) => typeof method !== 'string')) {
    throw new ClientRegistrationProblem(
      'invalid_client_metadata',
      'token_endpoint_auth_methods_supported must be a non-empty string array',
    );
  }
  if (!plural.includes('none')) {
    throw new ClientRegistrationProblem(
      'invalid_client_metadata',
      'Only public clients with token_endpoint_auth_method "none" are supported',
    );
  }
  return 'none';
}

function parseSingleTokenEndpointAuthMethod(value: unknown): 'none' {
  if (value === undefined || value === 'none') return 'none';
  throw new ClientRegistrationProblem(
    'invalid_client_metadata',
    'Only public clients with token_endpoint_auth_method "none" are supported',
  );
}
