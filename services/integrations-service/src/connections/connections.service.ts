import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GOOGLE_INTEGRATIONS,
  GOOGLE_INTEGRATION_SCOPES,
  type ConnectionSummary,
  type GoogleIntegration,
  type ListConnectionsResponse,
  type RemoveConnectionIntegrationResponse,
  type RequestContext,
  type StartConnectionRequest,
  type StartConnectionResponse,
} from '@second-memory/shared-types';
import { CalendarSelectionStore } from '../calendar/calendar-selection-store';
import { CalendarSyncStore } from '../calendar/calendar-sync-store';
import { GmailSyncStore } from '../gmail/gmail-sync-store';
import { toInstant, type ConnectionRecord } from './connection-record';
import { ConnectionLinkConflictError, ConnectionsStore } from './connections-store';
import { OAuthStateStore } from './oauth-state-store';
import {
  GOOGLE_IDENTITY_SCOPES,
  GoogleOAuthClient,
  googleScopesForIntegration,
  hasGoogleIntegrationScopes,
  missingGoogleScopes,
  normalizeGoogleScopes,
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
    private readonly connections: ConnectionsStore,
    private readonly states: OAuthStateStore,
    private readonly oauth: GoogleOAuthClient,
    private readonly cipher: TokenCipher,
    private readonly calendarSelection: CalendarSelectionStore,
    private readonly gmailSync: GmailSyncStore,
    private readonly calendarSync: CalendarSyncStore,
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
      requestedScopes = normalizeGoogleScopes([...GOOGLE_IDENTITY_SCOPES, ...existing.scopes]);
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
    if (!existing || existing.provider !== 'google') throw new NotFoundException('Connection not found');
    await this.withSyncLeases(context.userId, existing.providerAccountId, async () => {
      const current = await this.connections.findById(context.userId, connectionId);
      if (!current || current.provider !== 'google') throw new NotFoundException('Connection not found');
      if (hasGoogleIntegrationScopes(current.scopes, 'calendar')) {
        await this.calendarSelection.clearSelection(context.userId, current.providerAccountId);
      }
      await this.revokeAndDelete(context, current);
    });
  }

  async removeIntegration(
    context: RequestContext,
    connectionId: string,
    integration: GoogleIntegration,
  ): Promise<RemoveConnectionIntegrationResponse> {
    const existing = await this.connections.findById(context.userId, connectionId);
    if (!existing || existing.provider !== 'google') throw new NotFoundException('Connection not found');
    return this.withSyncLeases(context.userId, existing.providerAccountId, async () => {
      const current = await this.connections.findById(context.userId, connectionId);
      if (!current || current.provider !== 'google') throw new NotFoundException('Connection not found');

      const granted = hasGoogleIntegrationScopes(current.scopes, integration);
      if (integration === 'calendar') {
        await this.calendarSelection.clearSelection(context.userId, current.providerAccountId);
      }
      if (!granted) {
        return { connection: summary(current) };
      }

      const remaining = GOOGLE_INTEGRATIONS.filter(
        (candidate) => candidate !== integration && hasGoogleIntegrationScopes(current.scopes, candidate),
      );
      if (remaining.length === 0) {
        await this.revokeAndDelete(context, current);
        return { connection: null };
      }

      const remainingScopes = normalizeGoogleScopes([
        ...GOOGLE_IDENTITY_SCOPES,
        ...remaining.flatMap((candidate) => GOOGLE_INTEGRATION_SCOPES[candidate]),
      ]);
      const updated = await this.connections.updateConnectionScopes(
        context.userId,
        connectionId,
        remainingScopes,
        toInstant(),
      );
      if (!updated) throw new NotFoundException('Connection not found');
      return { connection: summary(updated) };
    });
  }

  private async withSyncLeases<T>(userId: string, providerAccountId: string, operation: () => Promise<T>): Promise<T> {
    const gmailLeaseId = randomUUID();
    const calendarLeaseId = randomUUID();
    const gmailAcquired = await this.gmailSync.acquireLease(userId, providerAccountId, gmailLeaseId);
    if (!gmailAcquired) throw syncInProgress();
    const calendarAcquired = await this.calendarSync.acquireLease(userId, providerAccountId, calendarLeaseId);
    if (!calendarAcquired) {
      await this.releaseLease('Gmail', () => this.gmailSync.releaseLease(userId, providerAccountId, gmailLeaseId));
      throw syncInProgress();
    }
    try {
      return await operation();
    } finally {
      await Promise.all([
        this.releaseLease('Gmail', () => this.gmailSync.releaseLease(userId, providerAccountId, gmailLeaseId)),
        this.releaseLease('Calendar', () => this.calendarSync.releaseLease(userId, providerAccountId, calendarLeaseId)),
      ]);
    }
  }

  private async releaseLease(label: string, release: () => Promise<void>): Promise<void> {
    try {
      await release();
    } catch (error) {
      this.logger.warn(
        `Failed to release ${label} sync lease: ${error instanceof Error ? error.name : 'UnknownError'}`,
      );
    }
  }

  private async revokeAndDelete(context: RequestContext, existing: ConnectionRecord): Promise<void> {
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
    const deleted = await this.connections.deleteConnection(context.userId, existing.connectionId);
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
    const missingRequested = missingGoogleScopes(grant.scopes, stateRecord.requestedScopes);
    if (missingRequested.length > 0) {
      this.logger.warn(`Google OAuth grant missing scopes: ${missingRequested.join(' ')}`);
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
        result = hasGoogleIntegrationScopes(existing.scopes, integration) ? 'reconnected' : 'connected';
      }
    }

    const requiredScopes = normalizeGoogleScopes([...stateRecord.requestedScopes, ...(existing?.scopes ?? [])]);
    const missingRequired = missingGoogleScopes(grant.scopes, requiredScopes);
    if (missingRequired.length > 0) {
      this.logger.warn(`Google OAuth grant missing scopes: ${missingRequired.join(' ')}`);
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
      scopes: normalizeGoogleScopes(grant.scopes),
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

function syncInProgress(): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'SYNC_IN_PROGRESS',
    message: 'A sync is already in progress',
  });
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
