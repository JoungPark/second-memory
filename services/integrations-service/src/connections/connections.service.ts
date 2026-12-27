import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ConnectionSummary,
  GoogleIntegration,
  ListConnectionsResponse,
  RequestContext,
  StartConnectionRequest,
  StartConnectionResponse,
} from '@second-memory/shared-types';
import { toInstant, type ConnectionRecord } from './connection-record';
import { ConnectionLinkConflictError, DynamoConnectionsStore } from './dynamo-connections-store';
import { DynamoStateStore } from './dynamo-state-store';
import {
  GOOGLE_IDENTITY_SCOPES,
  GOOGLE_INTEGRATION_SCOPES,
  GoogleOAuthClient,
  googleScopesForIntegration,
} from './google-oauth.client';
import { TokenCipher } from './token-cipher';

export const GOOGLE_CALLBACK_RESULTS = [
  'connected',
  'reconnected',
  'denied',
  'missing_scope',
  'missing_refresh_token',
  'invalid_state',
  'error',
] as const;
export type GoogleCallbackResult = (typeof GOOGLE_CALLBACK_RESULTS)[number];

export interface CallbackRedirect {
  result: GoogleCallbackResult;
  redirectUrl: string;
}

export interface GoogleCallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

const STATE_TTL_MS = 10 * 60 * 1000;

function createOAuthState(): string {
  return randomBytes(32).toString('base64url');
}

function createCodeVerifier(): string {
  return randomBytes(32).toString('base64url');
}

function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

@Injectable()
export class ConnectionsService {
  private readonly logger = new Logger(ConnectionsService.name);
  private readonly webReturnUrl: URL;

  constructor(
    config: ConfigService,
    private readonly connections: DynamoConnectionsStore,
    private readonly states: DynamoStateStore,
    private readonly oauth: GoogleOAuthClient,
    private readonly cipher: TokenCipher,
  ) {
    const raw = config.getOrThrow<string>('web.connectionsReturnUrl');
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error('WEB_CONNECTIONS_RETURN_URL must be a valid URL');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || /[?#]/.test(raw)) {
      throw new Error('WEB_CONNECTIONS_RETURN_URL must be an HTTP(S) URL without credentials, query, or fragment');
    }
    this.webReturnUrl = url;
  }

  async start(context: RequestContext, request: StartConnectionRequest): Promise<StartConnectionResponse> {
    const integration = request.integration ?? 'gmail';
    let requestedScopes: string[];

    if (request.connectionId) {
      const existing = await this.connections.findById(context.userId, request.connectionId);
      if (!existing || existing.provider !== 'google') {
        throw new NotFoundException('Connection not found');
      }
      requestedScopes = uniqueScopes([...GOOGLE_IDENTITY_SCOPES, ...existing.scopes]);
    } else {
      requestedScopes = googleScopesForIntegration(integration);
    }

    const state = createOAuthState();
    const codeVerifier = createCodeVerifier();
    await this.states.createState({
      state,
      userId: context.userId,
      tenantId: context.tenantId,
      kind: request.connectionId ? 'reconnect' : 'link',
      integration,
      requestedScopes,
      ...(request.connectionId ? { connectionId: request.connectionId } : {}),
      codeVerifier,
      expiresAt: toInstant(new Date(Date.now() + STATE_TTL_MS)),
    });
    return {
      authorizationUrl: this.oauth.buildAuthorizationUrl({
        state,
        codeChallenge: codeChallenge(codeVerifier),
        scopes: requestedScopes,
      }),
    };
  }

  async handleCallback(query: GoogleCallbackQuery): Promise<CallbackRedirect> {
    try {
      return await this.processCallback(query);
    } catch (error) {
      this.logger.warn(`Google connection callback failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
      return this.redirect('error');
    }
  }

  async list(context: RequestContext): Promise<ListConnectionsResponse> {
    const records = await this.connections.listByUser(context.userId);
    return { connections: records.map(summary) };
  }

  async remove(context: RequestContext, connectionId: string): Promise<void> {
    const existing = await this.connections.findById(context.userId, connectionId);
    if (!existing) throw new NotFoundException('Connection not found');
    try {
      const refreshToken = await this.cipher.decrypt(
        { ciphertext: existing.refreshTokenCiphertext, keyId: existing.refreshTokenKeyId },
        encryptionContext(existing),
      );
      try {
        await this.oauth.revokeToken(refreshToken);
      } catch {
        this.logger.warn('Google token revocation failed');
      }
    } catch {
      this.logger.warn('Unable to decrypt stored Google token for revocation');
    }
    const deleted = await this.connections.deleteConnection(context.userId, connectionId);
    if (!deleted) throw new NotFoundException('Connection not found');
  }

  private async processCallback(query: GoogleCallbackQuery): Promise<CallbackRedirect> {
    const stateRecord = query.state ? await this.states.consumeState(query.state) : undefined;
    if (!stateRecord) return this.redirect('invalid_state');
    const integration = stateRecord.integration;

    if (query.error) {
      return this.redirect(query.error === 'access_denied' ? 'denied' : 'error', integration);
    }
    if (!query.code) return this.redirect('error', integration);

    const grant = await this.oauth.exchangeCode(query.code, stateRecord.codeVerifier);
    if (missingScopes(grant.scopes, stateRecord.requestedScopes).length > 0) {
      return this.redirect('missing_scope', integration);
    }
    if (!grant.refreshToken) return this.redirect('missing_refresh_token', integration);

    const userInfo = await this.oauth.getUserInfo(grant.accessToken);
    let existing: ConnectionRecord | undefined;
    let result: GoogleCallbackResult = 'connected';

    if (stateRecord.kind === 'reconnect') {
      if (!stateRecord.connectionId) return this.redirect('error', integration);
      const target = await this.connections.findById(stateRecord.userId, stateRecord.connectionId);
      if (!target || target.provider !== 'google' || target.providerAccountId !== userInfo.providerAccountId) {
        return this.redirect('error', integration);
      }
      existing = target;
      result = 'reconnected';
    } else {
      existing = await this.connections.findByGoogleAccount(stateRecord.userId, userInfo.providerAccountId);
      if (existing) {
        result = hasIntegrationScopes(existing.scopes, integration) ? 'reconnected' : 'connected';
      }
    }

    const requiredScopes = uniqueScopes([...stateRecord.requestedScopes, ...(existing?.scopes ?? [])]);
    if (missingScopes(grant.scopes, requiredScopes).length > 0) {
      return this.redirect('missing_scope', integration);
    }

    const connectionId = existing?.connectionId ?? randomUUID();
    const encrypted = await this.cipher.encrypt(grant.refreshToken, {
      userId: stateRecord.userId,
      provider: 'google',
      providerAccountId: userInfo.providerAccountId,
      connectionId,
    });
    const now = toInstant();
    const record: ConnectionRecord = {
      connectionId,
      userId: stateRecord.userId,
      provider: 'google',
      providerAccountId: userInfo.providerAccountId,
      email: userInfo.email,
      scopes: uniqueScopes(grant.scopes),
      refreshTokenCiphertext: encrypted.ciphertext,
      refreshTokenKeyId: encrypted.keyId,
      status: 'active',
      linkedAt: existing?.linkedAt ?? now,
      updatedAt: now,
    };
    try {
      await this.connections.saveConnection(record);
    } catch (error) {
      if (error instanceof ConnectionLinkConflictError) return this.redirect('error', integration);
      throw error;
    }
    return this.redirect(result, integration);
  }

  private redirect(result: GoogleCallbackResult, integration?: GoogleIntegration): CallbackRedirect {
    const url = new URL('/integrations', this.webReturnUrl);
    url.searchParams.set('result', result);
    if (integration) url.searchParams.set('integration', integration);
    return { result, redirectUrl: url.toString() };
  }
}

function summary(record: ConnectionRecord): ConnectionSummary {
  return {
    id: record.connectionId,
    provider: record.provider,
    email: record.email,
    scopes: record.scopes,
    status: record.status,
    linkedAt: record.linkedAt,
    updatedAt: record.updatedAt,
  };
}

function encryptionContext(record: ConnectionRecord) {
  return {
    userId: record.userId,
    provider: record.provider,
    providerAccountId: record.providerAccountId,
    connectionId: record.connectionId,
  };
}

function uniqueScopes(scopes: readonly string[]): string[] {
  return [...new Set(scopes)];
}

function missingScopes(granted: readonly string[], required: readonly string[]): string[] {
  return required.filter((scope) => !granted.includes(scope));
}

function hasIntegrationScopes(scopes: readonly string[], integration: GoogleIntegration): boolean {
  return GOOGLE_INTEGRATION_SCOPES[integration].every((scope) => scopes.includes(scope));
}
