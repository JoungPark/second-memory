export function getMemoryApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_MEMORY_API_URL?.trim() ?? 'http://localhost:3001';
}

export function getAskApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_ASK_API_URL?.trim() ?? 'http://localhost:3002';
}

export function getUserApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_USER_API_URL?.trim() || 'http://localhost:3003';
}

export function getIntegrationsApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_INTEGRATIONS_API_URL?.trim() || 'http://localhost:3004';
}

export function getOAuthApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_OAUTH_API_URL?.trim() || 'http://localhost:3005';
}
