import type { OAuthGrantType } from './oauth.constants';

export type OAuthClientSource = 'cimd' | 'dcr';

export interface OAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  grantTypes: OAuthGrantType[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none';
  source: OAuthClientSource;
  createdAt?: string;
}

export interface OAuthClientResolver {
  resolveClient(clientId: string): Promise<OAuthClient | undefined>;
}

export const OAUTH_CLIENT_RESOLVER = Symbol('OAUTH_CLIENT_RESOLVER');
