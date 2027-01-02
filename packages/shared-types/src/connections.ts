export const CONNECTION_PROVIDERS = ['google'] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

export const GOOGLE_INTEGRATIONS = ['gmail', 'calendar'] as const;
export type GoogleIntegration = (typeof GOOGLE_INTEGRATIONS)[number];

export const GOOGLE_USERINFO_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GOOGLE_CALENDAR_LIST_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.owned.readonly';

export const GOOGLE_INTEGRATION_SCOPES: Record<GoogleIntegration, readonly string[]> = {
  gmail: [GMAIL_READONLY_SCOPE],
  calendar: [GOOGLE_CALENDAR_LIST_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE],
};

export function canonicalizeGoogleScope(scope: string): string {
  return scope === 'email' ? GOOGLE_USERINFO_EMAIL_SCOPE : scope;
}

export function normalizeGoogleScopes(scopes: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of scopes) {
    const scope = canonicalizeGoogleScope(raw.trim());
    if (!scope || seen.has(scope)) continue;
    seen.add(scope);
    normalized.push(scope);
  }
  return normalized;
}

export function missingGoogleScopes(granted: readonly string[], required: readonly string[]): string[] {
  const grantedScopes = new Set(granted.map(canonicalizeGoogleScope));
  return normalizeGoogleScopes(required).filter((scope) => !grantedScopes.has(scope));
}

export function hasGoogleIntegrationScopes(scopes: readonly string[], integration: GoogleIntegration): boolean {
  return missingGoogleScopes(scopes, GOOGLE_INTEGRATION_SCOPES[integration]).length === 0;
}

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

export interface RemoveConnectionIntegrationResponse {
  /** The remaining connection, or null when removing the last integration removed the account connection. */
  connection: ConnectionSummary | null;
}
