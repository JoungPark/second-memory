import { HttpException, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CreditsClientService } from '@second-memory/nest-credits';
import type { RequestContext } from '@second-memory/shared-types';
import { EmbeddingService, EmbeddingUnavailableError } from '../embedding/embedding.service';
import { OutboxRelayService } from '../queue/outbox-relay.service';
import { MemoriesRepository, MemoryWriteRejectedError } from './memories.repository';
import { MemoriesService } from './memories.service';

describe('MemoriesService', () => {
  let service: MemoriesService;
  let repository: jest.Mocked<MemoriesRepository>;
  let outboxRelay: jest.Mocked<OutboxRelayService>;
  let credits: { charge: jest.Mock; refund: jest.Mock };
  let embeddingService: {
    embedText: jest.Mock;
  };
  let warn: jest.SpyInstance;

  const context: RequestContext = {
    tenantId: 'tenant-1',
    userId: 'user-1',
  };

  const createService = async (storageMode: 'worker' | 'inline', options: { withCredits?: boolean } = {}) => {
    repository = {
      create: jest.fn(),
      delete: jest.fn(),
      findByIdempotencyKey: jest.fn(),
      findOwnedId: jest.fn(),
      findByIds: jest.fn(),
      list: jest.fn(),
      searchByVector: jest.fn(),
      searchByKeyword: jest.fn(),
      update: jest.fn(),
    } as unknown as jest.Mocked<MemoriesRepository>;
    outboxRelay = {
      relayPendingEvents: jest.fn().mockResolvedValue(0),
    } as unknown as jest.Mocked<OutboxRelayService>;
    embeddingService = {
      embedText: jest.fn(),
    };
    credits = { charge: jest.fn().mockResolvedValue('note-charge'), refund: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MemoriesService,
        ...(options.withCredits === false ? [] : [{ provide: CreditsClientService, useValue: credits }]),
        {
          provide: MemoriesRepository,
          useValue: repository,
        },
        {
          provide: OutboxRelayService,
          useValue: outboxRelay,
        },
        {
          provide: EmbeddingService,
          useValue: embeddingService,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: unknown) => {
              if (key === 'embedding.storageMode') {
                return storageMode;
              }

              if (key === 'embedding.model') {
                return 'sentence-transformers/all-MiniLM-L6-v2';
              }

              if (key === 'search.contextTopK') {
                return 2;
              }

              return defaultValue;
            }),
          },
        },
      ],
    }).compile();

    return module.get(MemoriesService);
  };

  beforeEach(async () => {
    service = await createService('worker');
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates and lists memories for the scoped user', async () => {
    repository.create.mockResolvedValue({
      created: true,
      memory: { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' },
    });
    repository.list.mockResolvedValue({
      items: [
        {
          id: 'memory-1',
          entryType: 'note',
          content: 'Remember to buy milk',
          occurredAt: '2026-08-11T00:00:00.000Z',
          createdAt: '2026-08-11T00:00:00.000Z',
        },
      ],
    });

    const created = await service.createMemory(context, {
      entryType: 'note',
      content: 'Remember to buy milk',
    });
    const listed = await service.listMemories(context, {});

    expect(created.id).toBe('memory-1');
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.content).toBe('Remember to buy milk');
    expect(outboxRelay.relayPendingEvents).toHaveBeenCalled();
  });

  it('relays outbox events in worker mode', async () => {
    service = await createService('worker');
    repository.create.mockResolvedValue({
      created: true,
      memory: { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' },
    });

    await service.createMemory(context, {
      entryType: 'note',
      content: 'Remember to buy milk',
    });

    expect(repository.create).toHaveBeenCalled();
    expect(outboxRelay.relayPendingEvents).toHaveBeenCalled();
  });

  it('embeds before insert and stores the vector in inline mode', async () => {
    service = await createService('inline');
    const vector = [1, 0, 0];
    embeddingService.embedText.mockResolvedValue(vector);
    repository.create.mockResolvedValue({
      created: true,
      memory: { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' },
    });

    await service.createMemory(context, {
      entryType: 'note',
      content: 'Inline capture',
    });

    expect(embeddingService.embedText).toHaveBeenCalledWith('Inline capture');
    expect(credits.charge).toHaveBeenCalledWith(context, 'capture');
    expect(credits.charge.mock.invocationCallOrder[0]).toBeLessThan(
      embeddingService.embedText.mock.invocationCallOrder[0],
    );
    expect(credits.refund).not.toHaveBeenCalled();
    expect(repository.create).toHaveBeenCalledWith(
      context,
      {
        entryType: 'note',
        content: 'Inline capture',
      },
      {
        vector,
        model: 'sentence-transformers/all-MiniLM-L6-v2',
      },
    );
    expect(outboxRelay.relayPendingEvents).not.toHaveBeenCalled();
  });

  it('omits related memories when includeContext is false or omitted', async () => {
    service = await createService('inline');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.create.mockResolvedValue({ created: true, memory });

    const omitted = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'Inline capture',
    });
    const disabled = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'Inline capture',
      includeContext: false,
    });

    expect(omitted).toEqual(memory);
    expect(omitted).not.toHaveProperty('relatedMemories');
    expect(disabled).toEqual(memory);
    expect(disabled).not.toHaveProperty('relatedMemories');
    expect(repository.searchByVector).not.toHaveBeenCalled();
  });

  it('returns related memories using the inline vector without a second embedding call', async () => {
    service = await createService('inline');
    const vector = [1, 0, 0];
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    const related = [
      {
        id: 'memory-2',
        entryType: 'self_talk' as const,
        content: 'Related reflection',
        occurredAt: '2026-08-10T00:00:00.000Z',
        score: 0.91,
      },
    ];
    embeddingService.embedText.mockResolvedValue(vector);
    repository.create.mockResolvedValue({ created: true, memory });
    repository.searchByVector.mockResolvedValue(related);

    const response = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'New reflection',
      includeContext: true,
    });

    expect(embeddingService.embedText).toHaveBeenCalledTimes(1);
    expect(repository.searchByVector).toHaveBeenCalledWith(context, { query: 'New reflection', topK: 2 }, vector, {
      excludeEntryId: 'memory-1',
    });
    expect(response).toEqual({ ...memory, relatedMemories: related });
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('returns an empty context list in worker mode', async () => {
    service = await createService('worker');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    repository.create.mockResolvedValue({ created: true, memory });

    const response = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'New reflection',
      includeContext: true,
    });

    expect(response).toEqual({ ...memory, relatedMemories: [] });
    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.searchByVector).not.toHaveBeenCalled();
  });

  it('returns an empty context list when post-commit context lookup fails', async () => {
    service = await createService('inline');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.create.mockResolvedValue({ created: true, memory });
    repository.searchByVector.mockRejectedValue(new Error('Search connection lost'));

    const response = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'New reflection',
      includeContext: true,
    });

    expect(response).toEqual({ ...memory, relatedMemories: [] });
    expect(credits.refund).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('memory_context_search_failed'));
  });

  it('returns 503 without DB writes when inline embedding fails', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockRejectedValue(new EmbeddingUnavailableError('Could not reach embedding service'));

    await expect(
      service.createMemory(context, {
        entryType: 'note',
        content: 'Inline capture',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    expect(repository.create).not.toHaveBeenCalled();
    expect(credits.refund).toHaveBeenCalledWith(context, 'note-charge');
  });

  it('reports a rejected internal summary write for Ask to refund', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockRejectedValue(new EmbeddingUnavailableError('Could not reach embedding service'));

    await expect(
      service.createInternalMemory(context, { entryType: 'conversation_summary', content: 'Summary' }),
    ).rejects.toMatchObject({ response: { statusCode: 503, code: 'MEMORY_WRITE_REJECTED' } });

    expect(repository.create).not.toHaveBeenCalled();
    expect(credits.charge).not.toHaveBeenCalled();
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('creates an internal email memory without charging Note credits', async () => {
    repository.create.mockResolvedValue({
      created: true,
      memory: { id: 'email-memory', createdAt: '2026-12-24T00:00:00.000Z' },
    });
    const request = {
      entryType: 'email' as const,
      content: 'Email summary memory',
      occurredAt: '2026-12-20T10:00:00.000Z',
      sourceReferences: ['https://mail.google.com/mail/u/0/#all/message-1'],
      idempotencyKey: 'gmail:1234567890:message-1',
    };

    await expect(service.createInternalMemory(context, request)).resolves.toEqual({
      id: 'email-memory',
      createdAt: '2026-12-24T00:00:00.000Z',
    });
    expect(repository.create).toHaveBeenCalledWith(context, request, undefined);
    expect(credits.charge).not.toHaveBeenCalled();
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('updates an internal memory with a fresh embedding and no credit charge', async () => {
    service = await createService('inline');
    const vector = [0, 1, 0];
    const request = {
      content: 'Updated calendar event memory',
      occurredAt: '2026-12-29T09:00:00.000Z',
      sourceReferences: ['https://calendar.google.com/event'],
    };
    repository.findOwnedId.mockResolvedValue('memory-1');
    embeddingService.embedText.mockResolvedValue(vector);
    repository.update.mockResolvedValue({ id: 'memory-1' });

    await expect(service.updateInternalMemory(context, 'memory-1', request)).resolves.toEqual({ id: 'memory-1' });

    expect(repository.findOwnedId).toHaveBeenCalledWith(context, 'memory-1');
    expect(embeddingService.embedText).toHaveBeenCalledWith(request.content);
    expect(repository.update).toHaveBeenCalledWith(context, 'memory-1', request, {
      vector,
      model: 'sentence-transformers/all-MiniLM-L6-v2',
    });
    expect(credits.charge).not.toHaveBeenCalled();
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('returns 404 before embedding when an internal memory update has no owned memory', async () => {
    service = await createService('inline');
    repository.findOwnedId.mockResolvedValue(undefined);

    await expect(
      service.updateInternalMemory(context, 'missing-memory', { content: 'Updated memory' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('returns 404 when an owned memory disappears before the update is saved', async () => {
    service = await createService('inline');
    repository.findOwnedId.mockResolvedValue('memory-1');
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.update.mockResolvedValue(undefined);

    await expect(
      service.updateInternalMemory(context, 'memory-1', { content: 'Updated memory' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 503 without writing when update embedding fails', async () => {
    service = await createService('inline');
    repository.findOwnedId.mockResolvedValue('memory-1');
    embeddingService.embedText.mockRejectedValue(new EmbeddingUnavailableError('Provider unavailable'));

    await expect(
      service.updateInternalMemory(context, 'memory-1', { content: 'Updated memory' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(repository.update).not.toHaveBeenCalled();
    expect(credits.charge).not.toHaveBeenCalled();
  });

  it('returns 503 when the internal memory update repository fails', async () => {
    service = await createService('inline');
    repository.findOwnedId.mockResolvedValue('memory-1');
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.update.mockRejectedValue(new Error('Database unavailable'));

    await expect(
      service.updateInternalMemory(context, 'memory-1', { content: 'Updated memory' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('deletes an internal memory through the scoped repository', async () => {
    repository.delete.mockResolvedValue(true);

    await expect(service.deleteInternalMemory(context, 'memory-1')).resolves.toBeUndefined();

    expect(repository.delete).toHaveBeenCalledWith(context, 'memory-1');
    expect(credits.charge).not.toHaveBeenCalled();
  });

  it('returns 404 when an internal memory delete finds no owned memory', async () => {
    repository.delete.mockResolvedValue(false);

    await expect(service.deleteInternalMemory(context, 'missing-memory')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 503 when the internal memory delete repository fails', async () => {
    repository.delete.mockRejectedValue(new Error('Database unavailable'));

    await expect(service.deleteInternalMemory(context, 'memory-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('skips embedding for duplicate idempotency keys in inline mode', async () => {
    service = await createService('inline');
    repository.findByIdempotencyKey.mockResolvedValue({
      id: 'memory-1',
      createdAt: '2026-08-11T00:00:00.000Z',
    });

    const response = await service.createMemory(context, {
      entryType: 'note',
      content: 'Inline capture',
      idempotencyKey: 'capture-1',
    });

    expect(response.id).toBe('memory-1');
    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
    expect(credits.charge).not.toHaveBeenCalled();
  });

  it('omits related memories on idempotency replays', async () => {
    service = await createService('inline');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    repository.findByIdempotencyKey.mockResolvedValue(memory);

    const response = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'Inline capture',
      idempotencyKey: 'capture-1',
      includeContext: true,
    });

    expect(response).toEqual(memory);
    expect(response).not.toHaveProperty('relatedMemories');
    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.searchByVector).not.toHaveBeenCalled();
  });

  it('returns the same entry for duplicate idempotency keys', async () => {
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    repository.create.mockResolvedValueOnce({ created: true, memory });

    const first = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'I felt calm today',
      idempotencyKey: 'capture-1',
    });
    repository.findByIdempotencyKey.mockResolvedValueOnce(memory);
    const second = await service.createMemory(context, {
      entryType: 'self_talk',
      content: 'I felt calm today',
      idempotencyKey: 'capture-1',
    });

    expect(second.id).toBe(first.id);
    expect(credits.charge).toHaveBeenCalledTimes(1);
  });

  it('refunds if a concurrent save won the idempotency race', async () => {
    service = await createService('inline');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.create.mockResolvedValueOnce({ created: false, memory });
    await expect(
      service.createMemory(context, {
        entryType: 'note',
        content: 'Note',
        idempotencyKey: 'same',
        includeContext: true,
      }),
    ).resolves.toEqual(memory);
    expect(credits.refund).toHaveBeenCalledWith(context, 'note-charge');
    expect(repository.searchByVector).not.toHaveBeenCalled();
  });

  it('keeps the debit if the database write might have committed', async () => {
    repository.create.mockRejectedValueOnce(new Error('Connection closed'));
    await expect(service.createMemory(context, { entryType: 'note', content: 'Note' })).rejects.toThrow(
      'Connection closed',
    );
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('refunds a confirmed database rollback and preserves the original error', async () => {
    const failure = new Error('Transaction rolled back');
    repository.create.mockRejectedValueOnce(new MemoryWriteRejectedError(failure));
    await expect(service.createMemory(context, { entryType: 'note', content: 'Note' })).rejects.toBe(failure);
    expect(credits.refund).toHaveBeenCalledWith(context, 'note-charge');
  });

  it('returns vector search results when embeddings are available', async () => {
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.searchByVector.mockResolvedValue([
      {
        id: 'memory-1',
        entryType: 'note',
        content: 'Trip to Kyoto',
        occurredAt: '2026-08-11T00:00:00.000Z',
        score: 0.92,
      },
    ]);

    const response = await service.searchMemories(context, {
      query: 'travel plans',
      topK: 5,
    });

    expect(response.results).toHaveLength(1);
    expect(embeddingService.embedText).toHaveBeenCalledWith('travel plans');
    expect(repository.searchByKeyword).not.toHaveBeenCalled();
    expect(credits.charge).not.toHaveBeenCalled();
  });

  it('falls back to keyword search when embedding API is unavailable', async () => {
    embeddingService.embedText.mockRejectedValue(new EmbeddingUnavailableError('Could not reach embedding API'));
    repository.searchByKeyword.mockResolvedValue({
      results: [
        {
          id: 'memory-3',
          entryType: 'self_talk',
          content: 'I felt calm today',
          occurredAt: '2026-08-11T00:00:00.000Z',
          score: 0.5,
        },
      ],
    });

    const response = await service.searchMemories(context, {
      query: 'calm',
      topK: 5,
    });

    expect(response.results).toHaveLength(1);
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).toHaveBeenCalled();
  });

  it('fetches memories by ids through the repository', async () => {
    const memories = [
      {
        id: 'memory-2',
        entryType: 'self_talk' as const,
        content: 'Related reflection',
        occurredAt: '2026-08-10T00:00:00.000Z',
      },
    ];
    repository.findByIds.mockResolvedValue(memories);

    const response = await service.getMemoriesByIds(context, { memoryIds: ['memory-2'] });

    expect(repository.findByIds).toHaveBeenCalledWith(context, ['memory-2']);
    expect(response).toEqual({ memories });
  });

  it('reports a 503 when memory lookup by ids fails', async () => {
    repository.findByIds.mockRejectedValue(new Error('Database unavailable'));

    await expect(service.getMemoriesByIds(context, { memoryIds: ['memory-2'] })).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('returns empty results for blank queries without calling search backends', async () => {
    const response = await service.searchMemories(context, {
      query: '   ',
      topK: 5,
    });

    expect(response.results).toEqual([]);
    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).not.toHaveBeenCalled();
  });

  it('charges one Note credit before embedding and keeps it on external search success', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.searchByVector.mockResolvedValue([
      {
        id: 'memory-1',
        entryType: 'note',
        content: 'Trip to Kyoto',
        occurredAt: '2026-08-11T00:00:00.000Z',
        score: 0.92,
      },
    ]);

    const response = await service.searchExternalMemories(context, { query: '  travel plans  ' });

    expect(response.results).toHaveLength(1);
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(credits.charge).toHaveBeenCalledWith(context, 'capture');
    expect(credits.charge.mock.invocationCallOrder[0]).toBeLessThan(
      embeddingService.embedText.mock.invocationCallOrder[0],
    );
    expect(embeddingService.embedText).toHaveBeenCalledWith('travel plans');
    expect(repository.searchByVector).toHaveBeenCalledWith(context, { query: 'travel plans', topK: 20 }, [1, 0, 0]);
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('keeps the Note credit charged for external search zero results', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.searchByVector.mockResolvedValue([]);
    repository.searchByKeyword.mockResolvedValue({ results: [] });

    const response = await service.searchExternalMemories(context, { query: 'missing memory', topK: 20 });

    expect(response).toEqual({ results: [] });
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(repository.searchByKeyword).toHaveBeenCalledWith(context, { query: 'missing memory', topK: 20 });
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('refunds the Note credit when external search falls back because embedding is unavailable', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockRejectedValue(new EmbeddingUnavailableError('Could not reach embedding API'));
    repository.searchByKeyword.mockResolvedValue({
      results: [
        {
          id: 'memory-3',
          entryType: 'self_talk',
          content: 'I felt calm today',
          occurredAt: '2026-08-11T00:00:00.000Z',
          score: 0.5,
        },
      ],
    });

    const response = await service.searchExternalMemories(context, { query: 'calm', topK: 20 });

    expect(response.results).toHaveLength(1);
    expect(credits.charge).toHaveBeenCalledWith(context, 'capture');
    expect(credits.refund).toHaveBeenCalledWith(context, 'note-charge');
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).toHaveBeenCalled();
  });

  it('refunds the Note credit when external search fails unexpectedly after charging', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.searchByVector.mockRejectedValue(new Error('Database unavailable'));

    await expect(service.searchExternalMemories(context, { query: 'travel plans', topK: 20 })).rejects.toThrow(
      'Database unavailable',
    );

    expect(credits.charge).toHaveBeenCalledWith(context, 'capture');
    expect(credits.refund).toHaveBeenCalledWith(context, 'note-charge');
  });

  it('propagates insufficient credits without embedding or refunding', async () => {
    service = await createService('inline');
    const insufficientCredits = new HttpException({ code: 'INSUFFICIENT_CREDITS', creditType: 'note' }, 429);
    credits.charge.mockRejectedValue(insufficientCredits);

    await expect(service.searchExternalMemories(context, { query: 'travel plans', topK: 20 })).rejects.toBe(
      insufficientCredits,
    );

    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).not.toHaveBeenCalled();
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('returns 503 for external search when the credits client is unavailable', async () => {
    service = await createService('inline', { withCredits: false });

    await expect(service.searchExternalMemories(context, { query: 'travel plans', topK: 20 })).rejects.toThrow(
      ServiceUnavailableException,
    );

    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).not.toHaveBeenCalled();
  });

  it('does not charge or embed external searches with blank queries', async () => {
    service = await createService('inline');

    const response = await service.searchExternalMemories(context, { query: '   ', topK: 20 });

    expect(response.results).toEqual([]);
    expect(credits.charge).not.toHaveBeenCalled();
    expect(embeddingService.embedText).not.toHaveBeenCalled();
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).not.toHaveBeenCalled();
  });

  it('creates MCP notes through the external save flow without related memories', async () => {
    service = await createService('inline');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.create.mockResolvedValue({ created: true, memory });

    const response = await service.createMcpMemory(context, {
      content: 'Save this note',
      idempotencyKey: 'mcp-save-1',
    });

    expect(response).toEqual(memory);
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(credits.charge).toHaveBeenCalledWith(context, 'capture');
    expect(repository.create).toHaveBeenCalledWith(
      context,
      {
        entryType: 'note',
        content: 'Save this note',
        idempotencyKey: 'mcp-save-1',
        includeContext: false,
      },
      { vector: [1, 0, 0], model: 'sentence-transformers/all-MiniLM-L6-v2' },
    );
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('charges once for repeated MCP saves with the same idempotency key', async () => {
    service = await createService('inline');
    const memory = { id: 'memory-1', createdAt: '2026-08-11T00:00:00.000Z' };
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.create.mockResolvedValue({ created: true, memory });

    await service.createMcpMemory(context, { content: 'Save this note', idempotencyKey: 'mcp-save-1' });
    repository.findByIdempotencyKey.mockResolvedValueOnce(memory);
    const second = await service.createMcpMemory(context, { content: 'Save this note', idempotencyKey: 'mcp-save-1' });

    expect(second).toEqual(memory);
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(embeddingService.embedText).toHaveBeenCalledTimes(1);
  });

  it('defaults MCP search to ten results and keeps the charge for zero matches', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockResolvedValue([1, 0, 0]);
    repository.searchByVector.mockResolvedValue([]);
    repository.searchByKeyword.mockResolvedValue({ results: [] });

    const response = await service.searchMcpMemories(context, { query: '  missing memory  ' });

    expect(response).toEqual({ results: [] });
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(embeddingService.embedText).toHaveBeenCalledWith('missing memory');
    expect(repository.searchByVector).toHaveBeenCalledWith(context, { query: 'missing memory', topK: 10 }, [1, 0, 0]);
    expect(repository.searchByKeyword).toHaveBeenCalledWith(context, { query: 'missing memory', topK: 10 });
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('refunds MCP search when embedding falls back to keywords', async () => {
    service = await createService('inline');
    embeddingService.embedText.mockRejectedValue(new EmbeddingUnavailableError('Could not reach embedding API'));
    repository.searchByKeyword.mockResolvedValue({ results: [] });

    const response = await service.searchMcpMemories(context, { query: 'travel plans', topK: 25 });

    expect(response).toEqual({ results: [] });
    expect(credits.charge).toHaveBeenCalledWith(context, 'capture');
    expect(credits.refund).toHaveBeenCalledWith(context, 'note-charge');
    expect(repository.searchByVector).not.toHaveBeenCalled();
    expect(repository.searchByKeyword).toHaveBeenCalledWith(context, { query: 'travel plans', topK: 25 });
  });
});
