import type { Request } from 'express';
import type { OAuthScope } from '@second-memory/shared-types';

export interface McpAuthContext {
  userId: string;
  tenantId: string;
  clientId: string;
  scopes: OAuthScope[];
  resource: string;
  expiresAt: string;
}

export interface AuthenticatedMcpRequest extends Request {
  mcpAuth?: McpAuthContext;
}

export class McpAuthenticationError extends Error {}
