import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { RequestContext } from '@second-memory/shared-types';
import { PrismaService } from '../database/prisma.service';
import { EntryEmbeddingStore } from '../embedding/entry-embedding.store';
import { MemoriesRepository } from './memories.repository';

describe('MemoriesRepository search', () => {
  let repository: MemoriesRepository;
  let prisma: {
    entry: {
      findMany: jest.Mock;
    };
    $queryRaw: jest.Mock;
  };
  let minSearchScore: number;

  const context: RequestContext = {
    tenantId: 'tenant-1',
    userId: 'user-1',
  };

  const createModule = async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MemoriesRepository,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: unknown) => {
              if (key === 'search.minScore') {
                return minSearchScore;
              }

              return defaultValue;
            }),
          },
        },
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: EntryEmbeddingStore,
          useValue: {
            store: jest.fn(),
          },
        },
      ],
    }).compile();

    return module.get(MemoriesRepository);
  };

  beforeEach(async () => {
    minSearchScore = 0;
    prisma = {
      entry: {
        findMany: jest.fn(),
      },
      $queryRaw: jest.fn(),
    };

    repository = await createModule();
  });

  it('returns vector search results', async () => {
    prisma.$queryRaw.mockResolvedValue([
      {
        id: 'memory-1',
        entry_type: 'note',
        content: 'Trip to Kyoto',
        occurred_at: new Date('2026-08-11T00:00:00.000Z'),
        score: 0.92,
      },
    ]);

    const response = await repository.searchByVector(
      context,
      {
        query: 'travel plans',
        topK: 5,
      },
      [1, 0, 0],
    );

    expect(response).toHaveLength(1);
    expect(response[0]).toEqual({
      id: 'memory-1',
      entryType: 'note',
      content: 'Trip to Kyoto',
      occurredAt: '2026-08-11T00:00:00.000Z',
      score: 0.92,
    });
    expect(prisma.entry.findMany).not.toHaveBeenCalled();
  });

  it('applies vector search exclusion and score overrides', async () => {
    prisma.$queryRaw.mockResolvedValue([]);

    await repository.searchByVector(
      context,
      {
        query: 'travel plans',
        topK: 3,
      },
      [1, 0, 0],
      { excludeEntryId: 'memory-1', minScore: 0.5 },
    );

    const serializedCall = JSON.stringify(prisma.$queryRaw.mock.calls[0]);
    expect(serializedCall).toContain('e.id <>');
    expect(serializedCall).toContain('memory-1');
    expect(serializedCall).toContain('0.5');
    expect(serializedCall).toContain('3');
  });

  it('uses the configured minimum score for vector search results', async () => {
    minSearchScore = 0.35;
    repository = await createModule();
    prisma.$queryRaw.mockResolvedValue([]);

    await repository.searchByVector(context, { query: 'unrelated', topK: 5 }, [1, 0, 0]);

    const serializedCall = JSON.stringify(prisma.$queryRaw.mock.calls[0]);
    expect(serializedCall).toContain('0.35');
  });

  it('fetches owned memories by ids in requested order and omits missing ids', async () => {
    prisma.entry.findMany.mockResolvedValue([
      {
        id: 'memory-2',
        entryType: 'note',
        content: 'Second memory',
        occurredAt: new Date('2026-08-10T00:00:00.000Z'),
      },
      {
        id: 'memory-1',
        entryType: 'self_talk',
        content: 'First memory',
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    ]);

    const response = await repository.findByIds(context, ['memory-1', 'missing', 'memory-2']);

    expect(prisma.entry.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: context.tenantId,
        userId: context.userId,
        id: { in: ['memory-1', 'missing', 'memory-2'] },
      },
      select: {
        id: true,
        entryType: true,
        content: true,
        occurredAt: true,
      },
    });
    expect(response).toEqual([
      {
        id: 'memory-1',
        entryType: 'self_talk',
        content: 'First memory',
        occurredAt: '2026-08-11T00:00:00.000Z',
      },
      {
        id: 'memory-2',
        entryType: 'note',
        content: 'Second memory',
        occurredAt: '2026-08-10T00:00:00.000Z',
      },
    ]);
  });

  it('returns no memories for an empty id list without querying', async () => {
    const response = await repository.findByIds(context, []);

    expect(response).toEqual([]);
    expect(prisma.entry.findMany).not.toHaveBeenCalled();
  });

  it('returns keyword search results', async () => {
    prisma.entry.findMany.mockResolvedValue([
      {
        id: 'memory-2',
        entryType: 'note',
        content: 'Project kickoff notes',
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    ]);

    const response = await repository.searchByKeyword(context, {
      query: 'kickoff',
      topK: 5,
    });

    expect(response.results).toHaveLength(1);
    expect(response.results[0]?.content).toContain('kickoff');
    expect(prisma.entry.findMany).toHaveBeenCalled();
  });

  it('does not apply the vector minimum score to keyword fallback results', async () => {
    minSearchScore = 0.5;
    repository = await createModule();
    prisma.entry.findMany.mockResolvedValue([
      {
        id: 'memory-4',
        entryType: 'note',
        content: 'A short calm note',
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    ]);

    const response = await repository.searchByKeyword(context, {
      query: 'calm',
      topK: 5,
    });

    expect(response.results).toHaveLength(1);
    expect(response.results[0]?.content).toBe('A short calm note');
    expect(response.results[0]?.score).toBeLessThan(0.5);
  });
});

describe('MemoriesRepository create', () => {
  let repository: MemoriesRepository;
  let prisma: {
    entry: {
      create: jest.Mock;
      findUnique: jest.Mock;
    };
    outboxEvent: {
      create: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let entryEmbeddingStore: {
    store: jest.Mock;
  };

  const context: RequestContext = {
    tenantId: 'tenant-1',
    userId: 'user-1',
  };

  const createRepository = async () => {
    entryEmbeddingStore = {
      store: jest.fn().mockResolvedValue(undefined),
    };
    prisma = {
      entry: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
      outboxEvent: {
        create: jest.fn(),
      },
      $transaction: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MemoriesRepository,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: unknown) => {
              if (key === 'search.minScore') {
                return 0;
              }

              return defaultValue;
            }),
          },
        },
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: EntryEmbeddingStore,
          useValue: entryEmbeddingStore,
        },
      ],
    }).compile();

    return module.get(MemoriesRepository);
  };

  it('writes an outbox event in worker mode', async () => {
    repository = await createRepository();
    const createdEntry = {
      id: 'entry-1',
      content: 'Capture from test',
      createdAt: new Date('2026-08-11T00:00:00.000Z'),
    };

    prisma.$transaction.mockImplementation(async (callback) =>
      callback({
        entry: {
          create: jest.fn().mockResolvedValue(createdEntry),
        },
        outboxEvent: {
          create: prisma.outboxEvent.create,
        },
      }),
    );
    prisma.outboxEvent.create.mockResolvedValue({});

    const response = await repository.create(context, {
      entryType: 'note',
      content: 'Capture from test',
    });

    expect(response).toMatchObject({ created: true, memory: { id: 'entry-1' } });
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateId: 'entry-1',
        eventType: 'entry.created',
        payload: {
          entryId: 'entry-1',
          tenantId: context.tenantId,
          userId: context.userId,
          content: 'Capture from test',
        },
      },
    });
  });

  it('stores entry and embedding in one transaction', async () => {
    repository = await createRepository();
    const createdEntry = {
      id: 'entry-2',
      content: 'Inline capture',
      createdAt: new Date('2026-08-11T00:00:00.000Z'),
    };
    const vector = [1, 0, 0];
    const tx = {
      entry: {
        create: jest.fn().mockResolvedValue(createdEntry),
      },
    };

    prisma.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await repository.create(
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

    expect(tx.entry.create).toHaveBeenCalled();
    expect(entryEmbeddingStore.store).toHaveBeenCalledWith(
      tx,
      'entry-2',
      vector,
      'sentence-transformers/all-MiniLM-L6-v2',
    );
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    expect(response).toMatchObject({ created: true, memory: { id: 'entry-2' } });
  });
});

describe('MemoriesRepository update and delete', () => {
  let repository: MemoriesRepository;
  let prisma: {
    entry: {
      findFirst: jest.Mock;
      update: jest.Mock;
      deleteMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let entryEmbeddingStore: {
    store: jest.Mock;
  };
  let tx: {
    entry: {
      findFirst: jest.Mock;
      update: jest.Mock;
    };
  };

  const context: RequestContext = {
    tenantId: 'tenant-1',
    userId: 'user-1',
  };
  const embedding = {
    vector: [0, 1, 0],
    model: 'text-embedding-3-small',
  };

  beforeEach(async () => {
    tx = {
      entry: {
        findFirst: jest.fn().mockResolvedValue({ id: 'entry-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    entryEmbeddingStore = {
      store: jest.fn().mockResolvedValue(undefined),
    };
    prisma = {
      entry: {
        findFirst: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MemoriesRepository,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: unknown) => {
              if (key === 'search.minScore') {
                return 0;
              }

              return defaultValue;
            }),
          },
        },
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: EntryEmbeddingStore,
          useValue: entryEmbeddingStore,
        },
      ],
    }).compile();

    repository = module.get(MemoriesRepository);
  });

  it('finds an owned entry ID scoped to the tenant and user', async () => {
    prisma.entry.findFirst.mockResolvedValue({ id: 'entry-1' });

    await expect(repository.findOwnedId(context, 'entry-1')).resolves.toBe('entry-1');
    expect(prisma.entry.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'entry-1',
        tenantId: context.tenantId,
        userId: context.userId,
      },
      select: { id: true },
    });

    prisma.entry.findFirst.mockResolvedValue(null);
    await expect(repository.findOwnedId(context, 'foreign-entry')).resolves.toBeUndefined();
  });

  it('updates an owned entry and replaces its embedding in one transaction', async () => {
    const request = {
      content: 'Updated calendar event',
      occurredAt: '2026-12-29T09:00:00.000Z',
      sourceReferences: ['https://calendar.google.com/event'],
    };

    const response = await repository.update(context, 'entry-1', request, embedding);

    expect(response).toEqual({ id: 'entry-1' });
    expect(tx.entry.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'entry-1',
        tenantId: context.tenantId,
        userId: context.userId,
      },
      select: { id: true },
    });
    expect(tx.entry.update).toHaveBeenCalledWith({
      where: { id: 'entry-1' },
      data: {
        content: request.content,
        occurredAt: new Date(request.occurredAt),
        sourceReferences: request.sourceReferences,
      },
    });
    expect(entryEmbeddingStore.store).toHaveBeenCalledWith(tx, 'entry-1', embedding.vector, embedding.model);
    expect(prisma.entry.update).not.toHaveBeenCalled();
  });

  it('preserves occurredAt and sourceReferences when they are omitted', async () => {
    await repository.update(context, 'entry-1', { content: 'Content only' }, embedding);

    expect(tx.entry.update).toHaveBeenCalledWith({
      where: { id: 'entry-1' },
      data: { content: 'Content only' },
    });
  });

  it('does not update or embed an unknown or foreign entry', async () => {
    tx.entry.findFirst.mockResolvedValue(null);

    const response = await repository.update(context, 'foreign-entry', { content: 'Updated' }, embedding);

    expect(response).toBeUndefined();
    expect(tx.entry.update).not.toHaveBeenCalled();
    expect(entryEmbeddingStore.store).not.toHaveBeenCalled();
  });

  it('deletes only an entry owned by the scoped tenant and user', async () => {
    prisma.entry.deleteMany.mockResolvedValue({ count: 1 });

    await expect(repository.delete(context, 'entry-1')).resolves.toBe(true);

    expect(prisma.entry.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 'entry-1',
        tenantId: context.tenantId,
        userId: context.userId,
      },
    });
  });

  it('reports false when no owned entry was deleted', async () => {
    prisma.entry.deleteMany.mockResolvedValue({ count: 0 });

    await expect(repository.delete(context, 'foreign-entry')).resolves.toBe(false);
  });
});
