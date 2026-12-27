export const CONNECTION_PROVIDERS = ['google'] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

export const GOOGLE_INTEGRATIONS = ['gmail', 'calendar'] as const;
export type GoogleIntegration = (typeof GOOGLE_INTEGRATIONS)[number];

export const CONNECTION_STATUSES = ['active', 'needs_reauth', 'revoked'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export interface ConnectionSummary {
  id: string;
  provider: ConnectionProvider;
  email: string;
  scopes: string[];
  status: ConnectionStatus;
  linkedAt: string;
  updatedAt: string;
}

export interface ListConnectionsResponse {
  connections: ConnectionSummary[];
}

export interface StartConnectionRequest {
  connectionId?: string;
  integration?: GoogleIntegration;
}

export interface StartConnectionResponse {
  authorizationUrl: string;
}
