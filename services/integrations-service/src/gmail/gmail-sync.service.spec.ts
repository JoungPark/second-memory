import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RequestContext } from '@second-memory/shared-types';
import { MemoryCaptureService } from '../capture/memory-capture.service';
import type { ConnectionRecord } from '../connections/connection-record';
import type { ConnectionsStore } from '../connections/connections-store';
import { GMAIL_READONLY_SCOPE } from '../connections/google-oauth.client';
import { ConnectionNeedsReauthError, type GoogleTokenService } from '../connections/google-token.service';
import {
  InsufficientIntegrationCreditsError,
  type IntegrationCreditsClient,
} from '../credits/integration-credits.client';
import type { InternalMemoryClient } from '../memory/internal-memory.client';
import type { EmailMemoryExtractor } from './email-memory-extractor.service';
import { GmailLabelMissingError, type GmailClient, type GmailMessage } from './gmail.client';
import { GmailSyncService } from './gmail-sync.service';
import type { GmailMessageRecord, GmailSyncStore } from './gmail-sync-store';

const alice: RequestContext = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};
const bob: RequestContext = {
  userId: '00000000-0000-4000-8000-000000000003',
  tenantId: '00000000-0000-4000-8000-000000000004',
};
const connection: ConnectionRecord = {
  connectionId: '00000000-0000-4000-8000-000000000011',
  userId: alice.userId,
  provider: 'google',
  providerAccountId: '123456789012345678901',
  email: 'alice@example.com',
  scopes: ['openid', 'email', GMAIL_READONLY_SCOPE],
  refreshTokenCiphertext: 'Y2lwaGVydGV4dA==',
  refreshTokenKeyId: 'key-arn',
  status: 'active',
  linkedAt: '2026-12-01T00:00:00.000000Z',
  updatedAt: '2026-12-01T00:00:00.000000Z',
};

function fakeMessage(messageId: string, text = `Body ${messageId}`): GmailMessage {
  return {
    id: messageId,
    internalDate: String(Date.parse('2026-12-20T10:00:00.000Z')),
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'Subject', value: `Subject ${messageId}` },
        { name: 'From', value: `sender-${messageId}@example.com` },
      ],
      body: { data: Buffer.from(text, 'utf8').toString('base64url') },
    },
  };
}

function recordKey(userId: string, providerAccountId: string, messageId: string) {
  return `${userId}:${providerAccountId}:${messageId}`;
}

function fixture(batchLimit = 5) {
  const records = new Map<string, GmailMessageRecord>();
  const connections = { findById: jest.fn() };
  const syncStore = {
    getMessageRecord: jest.fn(async (userId: string, sub: string, messageId: string) =>
      records.get(recordKey(userId, sub, messageId)),
    ),
    saveMessageRecord: jest.fn(async (record: GmailMessageRecord) => {
      records.set(recordKey(record.userId, record.providerAccountId, record.messageId), record);
    }),
    acquireLease: jest.fn().mockResolvedValue(true),
    releaseLease: jest.fn().mockResolvedValue(undefined),
  };
  const tokens = { getAccessToken: jest.fn().mockResolvedValue('access-token') };
  const gmail = {
    findLabelId: jest.fn().mockResolvedValue('Label_2'),
    listLabeledMessageIds: jest.fn().mockResolvedValue({ messageIds: [] }),
    getMessage: jest.fn(async (_token: string, messageId: string) => fakeMessage(messageId)),
  };
  const extractor = {
    extract: jest.fn(async (email: { text: string }) => `Memory ${email.text}`),
  };
  const credits = {
    charge: jest.fn().mockResolvedValue('charged'),
    refund: jest.fn().mockResolvedValue(undefined),
  };
  const memory = {
    createMemory: jest.fn(async (_context: RequestContext, request: { idempotencyKey: string }) => ({
      id: `memory-${request.idempotencyKey.split(':').at(-1)}`,
      createdAt: '2026-12-24T00:00:00.000Z',
    })),
  };
  const capture = new MemoryCaptureService(
    credits as unknown as IntegrationCreditsClient,
    memory as unknown as InternalMemoryClient,
  );
  const service = new GmailSyncService(
    new ConfigService({ gmailSync: { batchLimit } }),
    connections as unknown as ConnectionsStore,
    syncStore as unknown as GmailSyncStore,
    tokens as unknown as GoogleTokenService,
    gmail as unknown as GmailClient,
    extractor as unknown as EmailMemoryExtractor,
    capture,
  );
  connections.findById.mockResolvedValue(connection);
  return { service, connections, syncStore, records, tokens, gmail, extractor, credits, memory };
}

beforeEach(() => jest.clearAllMocks());

describe('GmailSyncService', () => {
  it('rejects unknown or unowned connections before acquiring a lease', async () => {
    const { service, connections, syncStore, tokens } = fixture();
    connections.findById.mockResolvedValueOnce(undefined);

    await expect(service.sync(alice, connection.connectionId)).rejects.toBeInstanceOf(NotFoundException);
    expect(syncStore.acquireLease).not.toHaveBeenCalled();
    expect(tokens.getAccessToken).not.toHaveBeenCalled();

    connections.findById.mockResolvedValueOnce(undefined);
    await expect(service.sync(bob, connection.connectionId)).rejects.toBeInstanceOf(NotFoundException);
    expect(connections.findById).toHaveBeenLastCalledWith(bob.userId, connection.connectionId);
    expect(syncStore.acquireLease).not.toHaveBeenCalled();
  });

  it('returns NEEDS_REAUTH for inactive connections before syncing', async () => {
    const { service, connections, syncStore } = fixture();
    connections.findById.mockResolvedValueOnce({ ...connection, status: 'needs_reauth' as const });
    const error = await service.sync(alice, connection.connectionId).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error).toMatchObject({ response: { code: 'NEEDS_REAUTH' } });
    expect(syncStore.acquireLease).not.toHaveBeenCalled();
  });

  it('returns INTEGRATION_NOT_CONNECTED when the connection no longer grants Gmail', async () => {
    const { service, connections, syncStore, tokens } = fixture();
    connections.findById.mockResolvedValueOnce({ ...connection, scopes: ['openid', 'email'] });
    const error = await service.sync(alice, connection.connectionId).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error).toMatchObject({ response: { code: 'INTEGRATION_NOT_CONNECTED' } });
    expect(syncStore.acquireLease).not.toHaveBeenCalled();
    expect(tokens.getAccessToken).not.toHaveBeenCalled();
  });

  it('returns SYNC_IN_PROGRESS when another sync holds the lease', async () => {
    const { service, syncStore, tokens } = fixture();
    syncStore.acquireLease.mockResolvedValueOnce(false);
    const error = await service.sync(alice, connection.connectionId).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error).toMatchObject({ response: { code: 'SYNC_IN_PROGRESS' } });
    expect(tokens.getAccessToken).not.toHaveBeenCalled();
    expect(syncStore.releaseLease).not.toHaveBeenCalled();
  });

  it('releases the lease and returns NEEDS_REAUTH when refresh discovers invalid_grant', async () => {
    const { service, syncStore, tokens } = fixture();
    tokens.getAccessToken.mockRejectedValueOnce(new ConnectionNeedsReauthError());
    const error = await service.sync(alice, connection.connectionId).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error).toMatchObject({ response: { code: 'NEEDS_REAUTH' } });
    expect(syncStore.releaseLease).toHaveBeenCalledWith(alice.userId, connection.providerAccountId, expect.any(String));
  });

  it('returns label_missing without listing or charging when the label does not exist', async () => {
    const { service, syncStore, gmail, credits, records } = fixture();
    gmail.findLabelId.mockRejectedValueOnce(new GmailLabelMissingError('second-memory'));

    await expect(service.sync(alice, connection.connectionId)).resolves.toEqual({
      connectionId: connection.connectionId,
      status: 'label_missing',
      scanned: 0,
      captured: [],
      skipped: 0,
      remaining: 0,
      stoppedReason: null,
    });
    expect(gmail.listLabeledMessageIds).not.toHaveBeenCalled();
    expect(gmail.getMessage).not.toHaveBeenCalled();
    expect(credits.charge).not.toHaveBeenCalled();
    expect(records.size).toBe(0);
    expect(syncStore.releaseLease).toHaveBeenCalledTimes(1);
  });

  it('skips done messages, respects the batch limit, captures new messages, and reports remaining', async () => {
    const { service, syncStore, gmail, extractor, credits, memory, records } = fixture(2);
    gmail.listLabeledMessageIds.mockResolvedValueOnce({ messageIds: ['m1', 'm2', 'm3', 'm4'] });
    records.set(recordKey(alice.userId, connection.providerAccountId, 'm1'), {
      userId: alice.userId,
      providerAccountId: connection.providerAccountId,
      messageId: 'm1',
      status: 'done',
      chargeId: '00000000-0000-4000-8000-000000000021',
      memoryId: 'memory-m1',
      updatedAt: '2026-12-23T00:00:00.000000Z',
    });

    const response = await service.sync(alice, connection.connectionId);
    expect(response).toMatchObject({
      connectionId: connection.connectionId,
      status: 'completed',
      scanned: 4,
      skipped: 1,
      remaining: 1,
      stoppedReason: 'batch_limit',
      captured: [
        {
          memoryId: 'memory-m2',
          subject: 'Subject m2',
          sender: 'sender-m2@example.com',
          occurredAt: '2026-12-20T10:00:00.000000Z',
          preview: 'Memory Body m2',
          sourceUrl: 'https://mail.google.com/mail/u/0/#all/m2',
        },
        {
          memoryId: 'memory-m3',
          subject: 'Subject m3',
          sender: 'sender-m3@example.com',
          occurredAt: '2026-12-20T10:00:00.000000Z',
          preview: 'Memory Body m3',
          sourceUrl: 'https://mail.google.com/mail/u/0/#all/m3',
        },
      ],
    });
    expect(syncStore.acquireLease).toHaveBeenCalledWith(alice.userId, connection.providerAccountId, expect.any(String));
    expect(syncStore.releaseLease).toHaveBeenCalledWith(alice.userId, connection.providerAccountId, expect.any(String));
    expect(gmail.getMessage).toHaveBeenCalledTimes(2);
    expect(gmail.getMessage).toHaveBeenCalledWith('access-token', 'm2');
    expect(extractor.extract).toHaveBeenCalledTimes(2);
    expect(credits.charge).toHaveBeenCalledTimes(2);
    expect(memory.createMemory).toHaveBeenCalledWith(alice, {
      entryType: 'email',
      content: 'Memory Body m2',
      occurredAt: '2026-12-20T10:00:00.000000Z',
      sourceReferences: ['https://mail.google.com/mail/u/0/#all/m2'],
      idempotencyKey: `gmail:${connection.providerAccountId}:m2`,
    });
    expect(records.get(recordKey(alice.userId, connection.providerAccountId, 'm2'))).toMatchObject({
      status: 'done',
      memoryId: 'memory-m2',
      generatedContent: 'Memory Body m2',
      subject: 'Subject m2',
      sender: 'sender-m2@example.com',
    });
    expect(records.has(recordKey(alice.userId, connection.providerAccountId, 'm4'))).toBe(false);
  });

  it('stops cleanly when Ask credits run out and leaves remaining messages for the next sync', async () => {
    const { service, syncStore, gmail, credits, records } = fixture(5);
    gmail.listLabeledMessageIds.mockResolvedValueOnce({ messageIds: ['m1', 'm2', 'm3'] });
    credits.charge
      .mockResolvedValueOnce('charged')
      .mockRejectedValueOnce(new InsufficientIntegrationCreditsError(0, '2026-12-25T00:00:00.000000Z'));

    await expect(service.sync(alice, connection.connectionId)).resolves.toEqual({
      connectionId: connection.connectionId,
      status: 'insufficient_credits',
      scanned: 3,
      captured: [
        {
          memoryId: 'memory-m1',
          subject: 'Subject m1',
          sender: 'sender-m1@example.com',
          occurredAt: '2026-12-20T10:00:00.000000Z',
          preview: 'Memory Body m1',
          sourceUrl: 'https://mail.google.com/mail/u/0/#all/m1',
        },
      ],
      skipped: 0,
      remaining: 2,
      stoppedReason: 'insufficient_credits',
      askRemaining: 0,
      resetsAt: '2026-12-25T00:00:00.000000Z',
    });
    expect(credits.charge).toHaveBeenCalledTimes(2);
    expect(gmail.getMessage).toHaveBeenCalledTimes(2);
    expect(credits.refund).not.toHaveBeenCalled();
    expect(records.get(recordKey(alice.userId, connection.providerAccountId, 'm2'))).toMatchObject({
      status: 'pending',
    });
    expect(records.has(recordKey(alice.userId, connection.providerAccountId, 'm3'))).toBe(false);
    expect(syncStore.releaseLease).toHaveBeenCalledTimes(1);
  });

  it('retries a summarized record without fetching Gmail, charging, or summarizing again', async () => {
    const { service, gmail, extractor, credits, memory, records } = fixture();
    gmail.listLabeledMessageIds.mockResolvedValueOnce({ messageIds: ['m1'] });
    records.set(recordKey(alice.userId, connection.providerAccountId, 'm1'), {
      userId: alice.userId,
      providerAccountId: connection.providerAccountId,
      messageId: 'm1',
      status: 'summarized',
      chargeId: '00000000-0000-4000-8000-000000000031',
      generatedContent: 'Saved memory text',
      subject: 'Saved subject',
      sender: 'saved@example.com',
      occurredAt: '2026-12-19T00:00:00.000000Z',
      updatedAt: '2026-12-24T00:00:00.000000Z',
    });

    const response = await service.sync(alice, connection.connectionId);
    expect(response.captured).toEqual([
      {
        memoryId: 'memory-m1',
        subject: 'Saved subject',
        sender: 'saved@example.com',
        occurredAt: '2026-12-19T00:00:00.000000Z',
        preview: 'Saved memory text',
        sourceUrl: 'https://mail.google.com/mail/u/0/#all/m1',
      },
    ]);
    expect(gmail.getMessage).not.toHaveBeenCalled();
    expect(extractor.extract).not.toHaveBeenCalled();
    expect(credits.charge).not.toHaveBeenCalled();
    expect(memory.createMemory).toHaveBeenCalledWith(
      alice,
      expect.objectContaining({
        content: 'Saved memory text',
        occurredAt: '2026-12-19T00:00:00.000000Z',
        idempotencyKey: `gmail:${connection.providerAccountId}:m1`,
      }),
    );
    expect(records.get(recordKey(alice.userId, connection.providerAccountId, 'm1'))?.status).toBe('done');
  });

  it('refunds and records a failed message when summarization fails after an earlier capture', async () => {
    const { service, gmail, extractor, credits, records, syncStore } = fixture();
    gmail.listLabeledMessageIds.mockResolvedValueOnce({ messageIds: ['m1', 'm2'] });
    extractor.extract
      .mockResolvedValueOnce('Memory Body m1')
      .mockRejectedValueOnce(new ServiceUnavailableException('LLM returned an empty response'));

    await expect(service.sync(alice, connection.connectionId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(credits.charge).toHaveBeenCalledTimes(2);
    expect(credits.refund).toHaveBeenCalledTimes(1);
    expect(credits.refund).toHaveBeenCalledWith(alice, expect.any(String));
    expect(records.get(recordKey(alice.userId, connection.providerAccountId, 'm1'))?.status).toBe('done');
    expect(records.get(recordKey(alice.userId, connection.providerAccountId, 'm2'))).toMatchObject({
      status: 'failed',
      lastError: 'llm_failed',
    });
    expect(syncStore.releaseLease).toHaveBeenCalledTimes(1);
  });

  it('maps ambiguous Gmail failures to 503 after releasing the lease', async () => {
    const { service, gmail, syncStore } = fixture();
    gmail.listLabeledMessageIds.mockRejectedValueOnce(new Error('network down'));
    await expect(service.sync(alice, connection.connectionId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(syncStore.releaseLease).toHaveBeenCalledTimes(1);
  });
});
