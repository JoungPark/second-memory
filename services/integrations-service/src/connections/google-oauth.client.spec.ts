import {
  GMAIL_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  GOOGLE_USERINFO_EMAIL_SCOPE,
  GoogleOAuthClient,
  GoogleOAuthError,
  googleScopesForIntegration,
} from './google-oauth.client';

const config = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'http://localhost:3004/v1/connections/google/callback',
};

function client() {
  return new GoogleOAuthClient(config);
}

afterEach(() => jest.restoreAllMocks());

describe('GoogleOAuthClient', () => {
  it('builds an offline PKCE authorization URL with the requested scopes', () => {
    const scopes = googleScopesForIntegration('gmail');
    const url = new URL(client().buildAuthorizationUrl({ state: 'state-1', codeChallenge: 'challenge-1', scopes }));
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: `openid ${GOOGLE_USERINFO_EMAIL_SCOPE} ${GMAIL_READONLY_SCOPE}`,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state: 'state-1',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
    });
  });

  it('builds Calendar authorization with read-only calendar list and owned event scopes', () => {
    const scopes = googleScopesForIntegration('calendar');
    const url = new URL(client().buildAuthorizationUrl({ state: 'state-2', codeChallenge: 'challenge-2', scopes }));
    expect(url.searchParams.get('scope')!.split(' ')).toEqual([
      'openid',
      GOOGLE_USERINFO_EMAIL_SCOPE,
      GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
      GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
    ]);
    expect(url.searchParams.get('scope')).not.toContain(GMAIL_READONLY_SCOPE);
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
  });

  it('normalizes the email alias, deduplicates scopes, and rejects an empty scope list', () => {
    const scopes = ['openid', 'email', GOOGLE_USERINFO_EMAIL_SCOPE, GMAIL_READONLY_SCOPE, GMAIL_READONLY_SCOPE];
    const url = new URL(client().buildAuthorizationUrl({ state: 'state-1', codeChallenge: 'challenge-1', scopes }));
    expect(url.searchParams.get('scope')).toBe(`openid ${GOOGLE_USERINFO_EMAIL_SCOPE} ${GMAIL_READONLY_SCOPE}`);
    expect(() =>
      client().buildAuthorizationUrl({ state: 'state-1', codeChallenge: 'challenge-1', scopes: [] }),
    ).toThrow('At least one OAuth scope is required');
  });

  it('exchanges an authorization code and returns the grant details', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
        scope: `openid ${GOOGLE_USERINFO_EMAIL_SCOPE} ${GMAIL_READONLY_SCOPE}`,
        token_type: 'Bearer',
        expires_in: 3600,
      }),
    );
    await expect(client().exchangeCode('auth-code', 'code-verifier')).resolves.toEqual({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      scopes: ['openid', GOOGLE_USERINFO_EMAIL_SCOPE, GMAIL_READONLY_SCOPE],
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://oauth2.googleapis.com/token');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code: 'auth-code',
      code_verifier: 'code-verifier',
      grant_type: 'authorization_code',
      redirect_uri: config.redirectUri,
    });
  });

  it('reports missing optional grant fields without inventing values', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ access_token: 'access-token', scope: '' }));
    await expect(client().exchangeCode('auth-code', 'code-verifier')).resolves.toEqual({
      accessToken: 'access-token',
      scopes: [],
    });
  });

  it('fails exchange and userinfo calls on invalid responses', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json('not-an-object'));
    await expect(client().exchangeCode('code', 'verifier')).rejects.toBeInstanceOf(GoogleOAuthError);
    await expect(client().exchangeCode('code', 'verifier')).rejects.toBeInstanceOf(GoogleOAuthError);
    await expect(client().exchangeCode('code', 'verifier')).rejects.toBeInstanceOf(GoogleOAuthError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('refreshes access tokens and returns a rotated refresh token when Google issues one', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          access_token: 'new-access-token',
          expires_in: 3600,
          refresh_token: 'rotated-refresh-token',
          token_type: 'Bearer',
        }),
      )
      .mockResolvedValueOnce(Response.json({ access_token: 'another-access-token', token_type: 'Bearer' }));
    await expect(client().refreshAccessToken('refresh-token')).resolves.toEqual({
      accessToken: 'new-access-token',
      refreshToken: 'rotated-refresh-token',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://oauth2.googleapis.com/token');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: 'refresh-token',
      grant_type: 'refresh_token',
    });
    await expect(client().refreshAccessToken('refresh-token')).resolves.toEqual({
      accessToken: 'another-access-token',
    });
  });

  it('classifies invalid_grant refresh failures', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ error: 'invalid_grant', error_description: 'Token has expired' }, { status: 400 }),
      )
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }));
    await expect(client().refreshAccessToken('refresh-token')).rejects.toMatchObject({
      name: 'GoogleOAuthError',
      code: 'invalid_grant',
      message: 'Google refresh token is invalid',
    });
    await expect(client().refreshAccessToken('refresh-token')).rejects.toMatchObject({
      name: 'GoogleOAuthError',
      message: 'Google token refresh failed',
    });
  });

  it('reads the stable Google account ID and email from userinfo', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ sub: '1234567890', email: 'alice@example.com' }));
    await expect(client().getUserInfo('access-token')).resolves.toEqual({
      providerAccountId: '1234567890',
      email: 'alice@example.com',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://openidconnect.googleapis.com/v1/userinfo');
    expect(init?.headers).toEqual({ Authorization: 'Bearer access-token' });
  });

  it('rejects userinfo responses without a subject or email', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ sub: '1234567890' }))
      .mockResolvedValueOnce(Response.json({ sub: '', email: 'alice@example.com' }));
    await expect(client().getUserInfo('access-token')).rejects.toBeInstanceOf(GoogleOAuthError);
    await expect(client().getUserInfo('access-token')).rejects.toBeInstanceOf(GoogleOAuthError);
  });

  it('revokes a token and rejects failed requests', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response('bad token', { status: 400 }));
    await expect(client().revokeToken('refresh-token')).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://oauth2.googleapis.com/revoke');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({ token: 'refresh-token' });
    await expect(client().revokeToken('refresh-token')).rejects.toBeInstanceOf(GoogleOAuthError);
  });

  it('requires complete OAuth client configuration', () => {
    for (const invalid of [
      { ...config, clientId: ' ' },
      { ...config, clientSecret: '' },
      { ...config, redirectUri: '' },
    ]) {
      expect(() => new GoogleOAuthClient(invalid)).toThrow(
        'Google OAuth client ID, client secret, and redirect URI are required',
      );
    }
  });
});
