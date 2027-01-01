import { OAUTH_GRANTS, type OAuthGrantType } from '../shared/oauth.constants';
import { ClientRegistrationProblem } from '../shared/oauth-errors';
import {
  isRecord,
  parseClientName,
  parseGrantTypeNames,
  parseRedirectUris,
  parseResponseTypes,
  selectSupportedGrantTypes,
  type ClientMetadataInput,
} from './client-metadata';

export function parseDcrMetadata(value: unknown): ClientMetadataInput {
  if (!isRecord(value)) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'Client metadata must be a JSON object');
  }
  const redirectUris = parseRedirectUris(value.redirect_uris);
  const grantTypeNames = parseGrantTypeNames(value.grant_types);
  if (grantTypeNames.some((grant) => !OAUTH_GRANTS.includes(grant as OAuthGrantType))) {
    throw new ClientRegistrationProblem('invalid_client_metadata', 'grant_types contains an unsupported grant');
  }
  return {
    clientName: parseClientName(value.client_name, redirectUris),
    redirectUris,
    grantTypes: selectSupportedGrantTypes(grantTypeNames),
    responseTypes: parseResponseTypes(value.response_types),
    tokenEndpointAuthMethod: parseTokenEndpointAuthMethod(value.token_endpoint_auth_method),
  };
}

function parseTokenEndpointAuthMethod(value: unknown): 'none' {
  if (value === undefined || value === 'none') return 'none';
  throw new ClientRegistrationProblem(
    'invalid_client_metadata',
    'Only public clients with token_endpoint_auth_method "none" are supported',
  );
}
