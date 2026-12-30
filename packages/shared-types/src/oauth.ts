export const OAUTH_SCOPES = ['memories:read', 'memories:write'] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

export interface OAuthConsentDetails {
  clientName: string;
  scopes: OAuthScope[];
  resource: string;
  redirectUri: string;
  redirectHost: string;
  expiresAt: string;
}

export interface OAuthConsentDecisionRequest {
  approve: boolean;
}

export interface OAuthConsentDecisionResponse {
  redirectUrl: string;
}

export interface OAuthGrantSummary {
  grantId: string;
  clientId: string;
  clientName: string;
  scopes: OAuthScope[];
  resource: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface OAuthGrantListResponse {
  grants: OAuthGrantSummary[];
}

export interface OAuthIntrospectionRequest {
  token: string;
}

export interface OAuthActiveIntrospectionResponse {
  active: true;
  userId: string;
  tenantId: string;
  clientId: string;
  scopes: OAuthScope[];
  resource: string;
  expiresAt: string;
}

export interface OAuthInactiveIntrospectionResponse {
  active: false;
}

export type OAuthIntrospectionResponse = OAuthActiveIntrospectionResponse | OAuthInactiveIntrospectionResponse;
