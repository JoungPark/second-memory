import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import type { OAuthScope } from '@second-memory/shared-types';
import { McpAuthService } from './mcp-auth.service';
import { McpAuthenticationError, type AuthenticatedMcpRequest, type McpAuthContext } from './mcp-auth.types';
import { McpSettings } from '../settings/mcp-settings';
import { requiredScopesForBody } from '../tools/tool-scopes';

const MAX_TOKEN_LENGTH = 2_048;

@Injectable()
export class McpAuthGuard implements CanActivate {
  constructor(
    private readonly auth: McpAuthService,
    private readonly settings: McpSettings,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedMcpRequest>();
    const response = http.getResponse<Response>();
    const requiredScopes = requiredScopesForBody(request.body);
    const token = extractBearerToken(readAuthorizationHeader(request.headers.authorization));

    if (!token) {
      throw this.unauthorized(response, requiredScopes, false);
    }

    let auth: McpAuthContext;
    try {
      auth = await this.auth.authenticate(token);
    } catch (error) {
      if (error instanceof McpAuthenticationError) {
        throw this.unauthorized(response, requiredScopes, true);
      }
      throw error;
    }

    const missingScope = requiredScopes.find((scope) => !auth.scopes.includes(scope));
    if (missingScope) {
      response.setHeader(
        'WWW-Authenticate',
        bearerChallenge(this.settings.resourceMetadataUrl, 'insufficient_scope', [missingScope]),
      );
      throw new ForbiddenException('Insufficient scope');
    }

    request.mcpAuth = auth;
    return true;
  }

  private unauthorized(response: Response, scopes: OAuthScope[], invalidToken: boolean): UnauthorizedException {
    response.setHeader(
      'WWW-Authenticate',
      bearerChallenge(this.settings.resourceMetadataUrl, invalidToken ? 'invalid_token' : undefined, scopes),
    );
    return new UnauthorizedException(invalidToken ? 'Invalid access token' : 'Unauthorized');
  }
}

function readAuthorizationHeader(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? (value[0] ?? '') : '';
}

function extractBearerToken(authorizationHeader: string): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader);
  const token = match?.[1]?.trim();
  return token && token.length <= MAX_TOKEN_LENGTH ? token : null;
}

function bearerChallenge(
  resourceMetadataUrl: string,
  error: 'invalid_token' | 'insufficient_scope' | undefined,
  scopes: OAuthScope[],
): string {
  const parameters = [
    ...(error ? [`error="${error}"`] : []),
    `resource_metadata="${resourceMetadataUrl}"`,
    ...(scopes.length > 0 ? [`scope="${scopes.join(' ')}"`] : []),
  ];
  return `Bearer ${parameters.join(', ')}`;
}
