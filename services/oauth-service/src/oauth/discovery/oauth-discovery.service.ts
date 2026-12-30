import { Injectable } from '@nestjs/common';
import { OAUTH_GRANTS, OAUTH_SCOPES } from '../shared/oauth.constants';
import { OAuthSettings } from '../shared/oauth-settings';

@Injectable()
export class OAuthDiscoveryService {
  constructor(private readonly settings: OAuthSettings) {}

  discoveryMetadata(): Record<string, unknown> {
    const issuer = this.settings.issuerUrl;
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      scopes_supported: [...OAUTH_SCOPES],
      response_types_supported: ['code'],
      grant_types_supported: [...OAUTH_GRANTS],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    };
  }
}
