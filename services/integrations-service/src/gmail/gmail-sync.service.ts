import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CapturedEmailMemory, GmailSyncResponse, RequestContext } from '@second-memory/shared-types';
import { MemoryCaptureService, type MemoryCaptureState } from '../capture/memory-capture.service';
import { toInstant, type ConnectionRecord } from '../connections/connection-record';
import { ConnectionsStore } from '../connections/connections-store';
import { hasGoogleIntegrationScopes } from '../connections/google-oauth.client';
import { ConnectionNeedsReauthError, GoogleTokenService } from '../connections/google-token.service';
import { InsufficientIntegrationCreditsError } from '../credits/integration-credits.client';
import { extractEmailContent, type ExtractedEmailContent } from './email-content';
import { EmailMemoryExtractor } from './email-memory-extractor.service';
import { GmailClient, GmailLabelMissingError } from './gmail.client';
import { GmailSyncStore, type GmailMessageRecord } from './gmail-sync-store';

@Injectable()
export class GmailSyncService {
  private readonly logger = new Logger(GmailSyncService.name);
  private readonly batchLimit: number;

  constructor(
    config: ConfigService,
    private readonly connections: ConnectionsStore,
    private readonly syncStore: GmailSyncStore,
    private readonly googleTokens: GoogleTokenService,
    private readonly gmail: GmailClient,
    private readonly extractor: EmailMemoryExtractor,
    private readonly capture: MemoryCaptureService,
  ) {
    this.batchLimit = config.get<number>('gmailSync.batchLimit', 5);
    if (!Number.isSafeInteger(this.batchLimit) || this.batchLimit < 1) {
      throw new Error('GMAIL_SYNC_BATCH_LIMIT must be a positive integer');
    }
  }

  async sync(context: RequestContext, connectionId: string): Promise<GmailSyncResponse> {
    const connection = await this.connections.findById(context.userId, connectionId);
    if (!connection || connection.provider !== 'google') {
      throw new NotFoundException('Connection not found');
    }
    if (!hasGoogleIntegrationScopes(connection.scopes, 'gmail')) {
      throw this.notConnected();
    }
    if (connection.status !== 'active') {
      throw this.needsReauth();
    }

    const leaseId = randomUUID();
    const acquired = await this.syncStore.acquireLease(context.userId, connection.providerAccountId, leaseId);
    if (!acquired) {
      throw new ConflictException({
        statusCode: 409,
        code: 'SYNC_IN_PROGRESS',
        message: 'A sync is already in progress',
      });
    }

    try {
      let accessToken: string;
      try {
        accessToken = await this.googleTokens.getAccessToken(connection);
      } catch (error) {
        if (error instanceof ConnectionNeedsReauthError) throw this.needsReauth();
        this.logger.warn(`Gmail token refresh failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
        throw new ServiceUnavailableException('Google service unavailable');
      }

      let labelId: string;
      try {
        labelId = await this.gmail.findLabelId(accessToken);
      } catch (error) {
        if (error instanceof GmailLabelMissingError) {
          return this.emptyResponse(connectionId, 'label_missing');
        }
        this.logger.warn(`Gmail label lookup failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
        throw new ServiceUnavailableException('Gmail service unavailable');
      }

      let messageIds: string[];
      try {
        messageIds = (await this.gmail.listLabeledMessageIds(accessToken, labelId)).messageIds;
      } catch (error) {
        this.logger.warn(`Gmail message listing failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
        throw new ServiceUnavailableException('Gmail service unavailable');
      }

      const captured: CapturedEmailMemory[] = [];
      let skipped = 0;
      let remaining = 0;
      let processed = 0;
      let stoppedReason: GmailSyncResponse['stoppedReason'] = null;
      let creditError: InsufficientIntegrationCreditsError | undefined;

      for (const messageId of messageIds) {
        const existingRecord = await this.syncStore.getMessageRecord(
          context.userId,
          connection.providerAccountId,
          messageId,
        );
        if (existingRecord?.status === 'done') {
          skipped++;
          continue;
        }
        if (creditError) {
          remaining++;
          continue;
        }
        if (processed >= this.batchLimit) {
          stoppedReason ??= 'batch_limit';
          remaining++;
          continue;
        }
        processed++;
        try {
          const result = await this.captureEmail(context, connection, accessToken, messageId, existingRecord);
          captured.push(result.captured);
        } catch (error) {
          if (error instanceof InsufficientIntegrationCreditsError) {
            creditError = error;
            stoppedReason = 'insufficient_credits';
            remaining++;
            continue;
          }
          throw error;
        }
      }

      return {
        connectionId,
        status: creditError ? 'insufficient_credits' : 'completed',
        scanned: messageIds.length,
        captured,
        skipped,
        remaining,
        stoppedReason,
        ...(creditError ? { askRemaining: creditError.askRemaining, resetsAt: creditError.resetsAt } : {}),
      };
    } finally {
      try {
        await this.syncStore.releaseLease(context.userId, connection.providerAccountId, leaseId);
      } catch (error) {
        this.logger.warn(`Failed to release Gmail sync lease: ${error instanceof Error ? error.name : 'UnknownError'}`);
      }
    }
  }

  private async captureEmail(
    context: RequestContext,
    connection: ConnectionRecord,
    accessToken: string,
    messageId: string,
    existingRecord: GmailMessageRecord | undefined,
  ): Promise<{ captured: CapturedEmailMemory }> {
    const summaryRetry = existingRecord?.status === 'summarized' && Boolean(existingRecord.generatedContent);
    let extracted: ExtractedEmailContent;
    if (summaryRetry) {
      extracted = {
        subject: existingRecord?.subject ?? '',
        sender: existingRecord?.sender ?? '',
        ...(existingRecord?.occurredAt ? { occurredAt: existingRecord.occurredAt } : {}),
        text: '',
      };
    } else {
      try {
        const message = await this.gmail.getMessage(accessToken, messageId);
        extracted = extractEmailContent(message);
      } catch (error) {
        this.logger.warn(`Gmail message fetch failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
        throw new ServiceUnavailableException('Gmail service unavailable');
      }
    }

    const occurredAt = extracted.occurredAt ?? existingRecord?.occurredAt;
    let record: GmailMessageRecord = existingRecord ?? {
      userId: context.userId,
      providerAccountId: connection.providerAccountId,
      messageId,
      status: 'pending',
      chargeId: randomUUID(),
      updatedAt: toInstant(),
    };
    const initial: MemoryCaptureState = {
      status: record.status,
      chargeId: record.chargeId,
      ...(record.generatedContent === undefined ? {} : { generatedContent: record.generatedContent }),
      ...(record.memoryId === undefined ? {} : { memoryId: record.memoryId }),
      ...(record.lastError === undefined ? {} : { lastError: record.lastError }),
    };
    const sourceUrl = `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(messageId)}`;
    const result = await this.capture.capture(
      {
        context,
        provider: 'gmail',
        externalId: messageId,
        sourceUrl,
        ...(occurredAt === undefined ? {} : { occurredAt }),
        idempotencyKey: `gmail:${connection.providerAccountId}:${messageId}`,
        entryType: 'email',
      },
      initial,
      async (state) => {
        const subject = extracted.subject || record.subject;
        const sender = extracted.sender || record.sender;
        const emailDate = occurredAt ?? record.occurredAt;
        record = {
          userId: context.userId,
          providerAccountId: connection.providerAccountId,
          messageId,
          status: state.status,
          chargeId: state.chargeId,
          ...(state.generatedContent === undefined ? {} : { generatedContent: state.generatedContent }),
          ...(state.memoryId === undefined ? {} : { memoryId: state.memoryId }),
          ...(state.lastError === undefined ? {} : { lastError: state.lastError }),
          ...(subject ? { subject } : {}),
          ...(sender ? { sender } : {}),
          ...(emailDate ? { occurredAt: emailDate } : {}),
          updatedAt: toInstant(),
        };
        await this.syncStore.saveMessageRecord(record);
      },
      () => this.extractor.extract(extracted),
    );

    const content = record.generatedContent ?? '';
    const preview = content.replace(/\s+/g, ' ').trim().slice(0, 200);
    return {
      captured: {
        memoryId: result.memoryId,
        subject: record.subject ?? extracted.subject ?? '',
        sender: record.sender ?? extracted.sender ?? '',
        occurredAt: record.occurredAt ?? occurredAt ?? toInstant(),
        preview,
        sourceUrl,
      },
    };
  }

  private needsReauth(): ConflictException {
    return new ConflictException({
      statusCode: 409,
      code: 'NEEDS_REAUTH',
      message: 'Google connection needs to be reconnected',
    });
  }

  private notConnected(): ConflictException {
    return new ConflictException({
      statusCode: 409,
      code: 'INTEGRATION_NOT_CONNECTED',
      message: 'Gmail is not connected for this account',
    });
  }

  private emptyResponse(connectionId: string, status: 'label_missing'): GmailSyncResponse {
    return {
      connectionId,
      status,
      scanned: 0,
      captured: [],
      skipped: 0,
      remaining: 0,
      stoppedReason: null,
    };
  }
}
