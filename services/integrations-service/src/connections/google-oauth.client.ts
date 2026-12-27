import type { GoogleIntegration } from '@second-memory/shared-types';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GOOGLE_CALENDAR_LIST_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.owned.readonly';

export const GOOGLE_IDENTITY_SCOPES = ['openid', 'email'] as const;
export const GOOGLE_INTEGRATION_SCOPES: Record<GoogleIntegration, readonly string[]> = {
  gmail: [GMAIL_READONLY_SCOPE],
  calendar: [GOOGLE_CALENDAR_LIST_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE],
};

export function googleScopesForIntegration(integration: GoogleIntegration): string[] {
  return [...GOOGLE_IDENTITY_SCOPES, ...GOOGLE_INTEGRATION_SCOPES[integration]];
}

export function hasGoogleIntegrationScopes(scopes: readonly string[], integration: GoogleIntegration): boolean {
  return GOOGLE_INTEGRATION_SCOPES[integration].every((scope) => scopes.includes(scope));
}

const AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const REQUEST_TIMEOUT_MS = 5_000;

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleTokenGrant {
  accessToken: string;
  refreshToken?: string;
  scopes: string[];
}

export interface GoogleAccessTokenGrant {
  accessToken: string;
  refreshToken?: string;
}

export interface GoogleUserInfo {
  providerAccountId: string;
  email: string;
}

export class GoogleOAuthError extends Error {
  constructor(
    message = 'Google OAuth request failed',
    readonly code?: string,
  ) {
    super(message);
    this.name = 'GoogleOAuthError';
  }
}

export class GoogleOAuthClient {
  constructor(private readonly config: GoogleOAuthConfig) {
    if (!config.clientId.trim() || !config.clientSecret.trim() || !config.redirectUri.trim()) {
      throw new Error('Google OAuth client ID, client secret, and redirect URI are required');
    }
  }

  buildAuthorizationUrl(params: { state: string; codeChallenge: string; scopes: readonly string[] }): string {
    const scopes = [...new Set(params.scopes)];
    if (scopes.length === 0) throw new GoogleOAuthError('At least one OAuth scope is required');

    const url = new URL(AUTHORIZATION_URL);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scopes.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', params.state);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokenGrant> {
    const response = await this.request(TOKEN_URL, {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: this.config.redirectUri,
    });
    const payload = await this.readJson(response);
    const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
    if (!accessToken) throw new GoogleOAuthError();
    const refreshToken =
      typeof payload.refresh_token === 'string' && payload.refresh_token ? payload.refresh_token : undefined;
    const scopes = typeof payload.scope === 'string' ? payload.scope.split(/\s+/).filter(Boolean) : [];
    return { accessToken, ...(refreshToken === undefined ? {} : { refreshToken }), scopes };
  }

  async refreshAccessToken(refreshToken: string): Promise<GoogleAccessTokenGrant> {
    if (!refreshToken) throw new GoogleOAuthError();
    const response = await this.request(TOKEN_URL, {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    if (!response.ok) {
      const errorPayload = await this.tryReadJson(response);
      const code = typeof errorPayload?.error === 'string' ? errorPayload.error : undefined;
      throw new GoogleOAuthError(
        code === 'invalid_grant' ? 'Google refresh token is invalid' : 'Google token refresh failed',
        code,
      );
    }
    const payload = await this.readJson(response);
    const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
    if (!accessToken) throw new GoogleOAuthError();
    const rotatedRefreshToken =
      typeof payload.refresh_token === 'string' && payload.refresh_token ? payload.refresh_token : undefined;
    return { accessToken, ...(rotatedRefreshToken === undefined ? {} : { refreshToken: rotatedRefreshToken }) };
  }

  async getUserInfo(accessToken: string): Promise<GoogleUserInfo> {
    const response = await fetch(USERINFO_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new GoogleOAuthError();
    }
    const payload = await this.readJson(response);
    const providerAccountId = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    if (!providerAccountId || !email) throw new GoogleOAuthError();
    return { providerAccountId, email };
  }

  async revokeToken(token: string): Promise<void> {
    const response = await this.request(REVOKE_URL, { token });
    if (!response.ok) {
      await response.body?.cancel();
      throw new GoogleOAuthError();
    }
  }

  private async request(url: string, body: Record<string, string>): Promise<Response> {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'error',
    });
  }

  private async readJson(response: Response): Promise<Record<string, unknown>> {
    const payload = await this.tryReadJson(response);
    if (!payload) throw new GoogleOAuthError();
    return payload;
  }

  private async tryReadJson(response: Response): Promise<Record<string, unknown> | undefined> {
    try {
      const payload = (await response.json()) as unknown;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
      return payload as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }
}
