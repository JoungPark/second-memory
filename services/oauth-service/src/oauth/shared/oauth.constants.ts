import { OAUTH_SCOPES, type OAuthScope } from '@second-memory/shared-types';

export { OAUTH_SCOPES };
export type { OAuthScope };

export const OAUTH_GRANTS = ['authorization_code', 'refresh_token'] as const;
export const OAUTH_RESPONSE_TYPES = ['code'] as const;

export const AUTHORIZATION_REQUEST_TTL_SECONDS = 10 * 60;
export const AUTHORIZATION_CODE_TTL_SECONDS = 60;
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

export const DCR_LIMIT_PER_WINDOW = 10;
export const DCR_WINDOW_SECONDS = 60 * 60;

export const CIMD_MAX_BYTES = 16 * 1024;
export const CIMD_TIMEOUT_MS = 3_000;
export const MAX_CLIENT_NAME_LENGTH = 200;
export const MAX_REDIRECT_URIS = 10;
export const MAX_REDIRECT_URI_LENGTH = 2_048;
export const MAX_STATE_LENGTH = 512;

export type OAuthGrantType = (typeof OAUTH_GRANTS)[number];

export function canonicalScopes(scopes: readonly string[] | undefined): OAuthScope[] | undefined {
  if (!scopes || scopes.length === 0) return undefined;
  const requested = new Set(scopes);
  if ([...requested].some((scope) => !OAUTH_SCOPES.includes(scope as OAuthScope))) return undefined;
  return OAUTH_SCOPES.filter((scope) => requested.has(scope));
}

export function parseScopeList(scope: string | undefined): OAuthScope[] | undefined {
  if (scope === undefined) return undefined;
  const tokens = scope.trim().split(/\s+/).filter(Boolean);
  return canonicalScopes(tokens);
}

export function scopesEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((scope, index) => scope === right[index]);
}
