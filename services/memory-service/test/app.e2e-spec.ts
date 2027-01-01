import { HttpException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { IdentityClientService } from '@second-memory/nest-auth';
import { CreditsClientService } from '@second-memory/nest-credits';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { configureHttp } from '../src/app-http';
import { AppModule } from '../src/app.module';
import { EmbeddingService, EmbeddingUnavailableError } from '../src/embedding/embedding.service';
import { MemoriesRepository } from '../src/memories/memories.repository';
import { OutboxRelayService } from '../src/queue/outbox-relay.service';
import { createTestAccount, disconnectDatabase, prisma, resetDatabase, testIdentityClient } from './test-database';

afterAll(disconnectDatabase);

const testCredits = {
  charge: jest.fn().mockResolvedValue('note-charge'),
  refund: jest.fn().mockResolvedValue(undefined),
};

describe('MemoryService (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    process.env.EMBEDDING_STORAGE_MODE = 'worker';
    await resetDatabase();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule.forProfile('server')],
    })
      .overrideProvider(IdentityClientService)
      .useValue(testIdentityClient)
      .overrideProvider(CreditsClientService)
      .useValue(testCredits)
      .overrideProvider(OutboxRelayService)
      .useValue({ relayPendingEvents: jest.fn().mockResolvedValue(0) })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app, 'server');
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    delete process.env.EMBEDDING_STORAGE_MODE;
  });

  it('GET /health returns ok', () => {
    return request(app.getHttpServer()).get('/health').expect(200).expect({
      status: 'ok',
      service: 'memory-service',
      database: 'ok',
    });
  });

  it('POST /v1/memories creates a memory when auth headers are present', async () => {
    createTestAccount('firebase-user-1');
    const response = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-user-1')
      .send({
        entryType: 'note',
        content: 'Capture from e2e test',
      })
      .expect(201);

    expect(response.body.id).toBeDefined();
    expect(response.body.createdAt).toBeDefined();

    const outboxEvents = await prisma.outboxEvent.findMany({
      where: { aggregateId: response.body.id },
    });
    expect(outboxEvents).toHaveLength(1);
    expect(outboxEvents[0]?.eventType).toBe('entry.created');
  });

  it('returns an empty context list in worker mode', async () => {
    createTestAccount('firebase-user-worker-context');
    const response = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-user-worker-context')
      .send({
        entryType: 'self_talk',
        content: 'Worker mode context capture',
        includeContext: true,
      })
      .expect(201);

    expect(response.body.relatedMemories).toEqual([]);
  });

  it('POST /v1/memories rejects requests without Authorization header', () => {
    return request(app.getHttpServer())
      .post('/v1/memories')
      .send({
        entryType: 'note',
        content: 'Missing auth token',
      })
      .expect(401);
  });

  it('captures and lists memories under the existing account IDs', async () => {
    const token = 'firebase-existing-account';
    const owner = createTestAccount(token);
    const previouslyCaptured = await prisma.entry.create({
      data: {
        ...owner,
        entryType: 'note',
        content: 'A note from before the cutover',
        occurredAt: new Date(),
      },
    });

    const first = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entryType: 'note',
        content: 'First request',
      })
      .expect(201);

    const listFirst = await request(app.getHttpServer())
      .get('/v1/memories')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listFirst.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.body.id }),
        expect.objectContaining({ id: previouslyCaptured.id }),
      ]),
    );
    expect(await prisma.entry.findUnique({ where: { id: first.body.id } })).toMatchObject(owner);
  });
});

describe('MemoryService inline storage mode (e2e)', () => {
  let app: INestApplication;
  const axisVector = (axis: number) => Array.from({ length: 1536 }, (_, index) => (index === axis ? 1 : 0));
  const inlineVector = axisVector(0);

  const seedMemory = async (
    account: { tenantId: string; userId: string },
    entryType: 'note' | 'self_talk' | 'conversation_summary',
    content: string,
    vector: number[] = inlineVector,
  ) => {
    const entry = await prisma.entry.create({
      data: {
        ...account,
        entryType,
        content,
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    });
    const vectorLiteral = `[${vector.join(',')}]`;
    await prisma.$executeRaw`
      INSERT INTO entry_embeddings (entry_id, embedding, model, embedded_at)
      VALUES (${entry.id}::uuid, ${vectorLiteral}::vector, 'test-model', NOW())
    `;
    return entry;
  };

  beforeEach(async () => {
    process.env.EMBEDDING_STORAGE_MODE = 'inline';
    process.env.MIN_SEARCH_SCORE = '0.35';
    await resetDatabase();
    testCredits.charge.mockClear();
    testCredits.refund.mockClear();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule.forProfile('lambda-web')],
    })
      .overrideProvider(IdentityClientService)
      .useValue(testIdentityClient)
      .overrideProvider(CreditsClientService)
      .useValue(testCredits)
      .overrideProvider(EmbeddingService)
      .useValue({
        embedText: jest.fn().mockResolvedValue(inlineVector),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app, 'lambda-web');
    await app.init();
    jest.mocked(app.get(EmbeddingService).embedText).mockClear();
  });

  afterEach(async () => {
    await app.close();
    delete process.env.EMBEDDING_STORAGE_MODE;
    delete process.env.MIN_SEARCH_SCORE;
  });

  it('stores embeddings directly without writing outbox events', async () => {
    createTestAccount('firebase-user-inline');
    const response = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-user-inline')
      .send({
        entryType: 'note',
        content: 'Inline capture from e2e test',
      })
      .expect(201);

    const outboxEvents = await prisma.outboxEvent.findMany({
      where: { aggregateId: response.body.id },
    });
    const embedding = await prisma.$queryRaw<Array<{ entry_id: string }>>`
      SELECT entry_id
      FROM entry_embeddings
      WHERE entry_id = ${response.body.id}::uuid
    `;

    expect(outboxEvents).toHaveLength(0);
    expect(embedding).toHaveLength(1);
  });

  it('omits related memories unless includeContext is true', async () => {
    createTestAccount('firebase-context-disabled');
    jest.mocked(app.get(EmbeddingService).embedText).mockResolvedValue(inlineVector);

    const omitted = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-disabled')
      .send({ entryType: 'self_talk', content: 'Capture without context' })
      .expect(201);
    const disabled = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-disabled')
      .send({ entryType: 'self_talk', content: 'Capture with disabled context', includeContext: false })
      .expect(201);

    expect(omitted.body).not.toHaveProperty('relatedMemories');
    expect(disabled.body).not.toHaveProperty('relatedMemories');
  });

  it('returns up to CONTEXT_TOP_K related memories excluding the new entry', async () => {
    createTestAccount('firebase-context-enabled');
    const embedText = jest.mocked(app.get(EmbeddingService).embedText);
    embedText.mockImplementation(async (text) => (text.startsWith('Unrelated') ? axisVector(1) : axisVector(0)));

    for (let index = 0; index < 6; index += 1) {
      await request(app.getHttpServer())
        .post('/v1/memories')
        .set('Authorization', 'Bearer firebase-context-enabled')
        .send({ entryType: 'self_talk', content: `Related reflection ${index}` })
        .expect(201);
    }
    await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-enabled')
      .send({ entryType: 'self_talk', content: 'Unrelated reflection' })
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-enabled')
      .send({ entryType: 'self_talk', content: 'New reflection', includeContext: true })
      .expect(201);

    expect(response.body.relatedMemories).toHaveLength(5);
    expect(response.body.relatedMemories).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: response.body.id })]),
    );
    for (const memory of response.body.relatedMemories) {
      expect(memory.content).toMatch(/^Related reflection/);
      expect(memory.score).toBeGreaterThanOrEqual(0.35);
    }
  });

  it('omits related memories on idempotent context captures', async () => {
    createTestAccount('firebase-context-idempotent');
    const embedText = jest.mocked(app.get(EmbeddingService).embedText);
    embedText.mockResolvedValue(inlineVector);
    await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-idempotent')
      .send({ entryType: 'self_talk', content: 'Existing reflection' })
      .expect(201);
    embedText.mockClear();

    const payload = {
      entryType: 'self_talk',
      content: 'Idempotent reflection',
      idempotencyKey: 'context-idempotency',
      includeContext: true,
    };
    const first = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-idempotent')
      .send(payload)
      .expect(201);
    const retry = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-idempotent')
      .send(payload)
      .expect(201);

    expect(first.body.relatedMemories).toEqual([expect.objectContaining({ content: 'Existing reflection' })]);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.body).not.toHaveProperty('relatedMemories');
    expect(embedText).toHaveBeenCalledTimes(1);
  });

  it('returns 201 with an empty context when post-commit search fails', async () => {
    createTestAccount('firebase-context-failure');
    jest.mocked(app.get(EmbeddingService).embedText).mockResolvedValue(inlineVector);
    testCredits.charge.mockClear();
    testCredits.refund.mockClear();
    const searchSpy = jest
      .spyOn(app.get(MemoriesRepository), 'searchByVector')
      .mockRejectedValueOnce(new Error('Search unavailable'));

    const response = await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-context-failure')
      .send({ entryType: 'self_talk', content: 'Saved during search outage', includeContext: true })
      .expect(201);

    expect(response.body.relatedMemories).toEqual([]);
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(await prisma.entry.findUnique({ where: { id: response.body.id } })).not.toBeNull();
    expect(testCredits.refund).not.toHaveBeenCalled();
  });

  it('fetches owned memories by ids for internal callers', async () => {
    const owner = createTestAccount('by-ids-owner');
    const otherTenant = createTestAccount('by-ids-other-tenant');
    const sameTenantOtherUser = createTestAccount('by-ids-same-tenant', owner.tenantId);
    const first = await prisma.entry.create({
      data: {
        ...owner,
        entryType: 'self_talk',
        content: 'First memory',
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    });
    const second = await prisma.entry.create({
      data: {
        ...owner,
        entryType: 'note',
        content: 'Second memory',
        occurredAt: new Date('2026-08-10T00:00:00.000Z'),
      },
    });
    const foreignTenant = await prisma.entry.create({
      data: {
        ...otherTenant,
        entryType: 'self_talk',
        content: 'Other tenant memory',
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    });
    const foreignUser = await prisma.entry.create({
      data: {
        ...sameTenantOtherUser,
        entryType: 'self_talk',
        content: 'Other user memory',
        occurredAt: new Date('2026-08-11T00:00:00.000Z'),
      },
    });

    const internalModule = await Test.createTestingModule({
      imports: [AppModule.forProfile('lambda-web-internal')],
    })
      .overrideProvider(EmbeddingService)
      .useValue({ embedText: jest.fn() })
      .compile();
    const internalApp = internalModule.createNestApplication();
    configureHttp(internalApp, 'lambda-web-internal');
    await internalApp.init();
    try {
      const lookup = ({ tenantId, userId }: typeof owner, memoryIds: string[]) =>
        request(internalApp.getHttpServer())
          .post('/internal/v1/memories/by-ids')
          .set('x-tenant-id', tenantId)
          .set('x-user-id', userId)
          .send({ memoryIds });

      const response = await lookup(owner, [
        second.id,
        randomUUID(),
        first.id,
        foreignTenant.id,
        foreignUser.id,
      ]).expect(200);
      expect(response.body).toEqual({
        memories: [
          {
            id: second.id,
            entryType: 'note',
            content: 'Second memory',
            occurredAt: second.occurredAt.toISOString(),
          },
          {
            id: first.id,
            entryType: 'self_talk',
            content: 'First memory',
            occurredAt: first.occurredAt.toISOString(),
          },
        ],
      });

      for (const account of [otherTenant, sameTenantOtherUser]) {
        await lookup(account, [first.id, second.id]).expect(200, { memories: [] });
      }

      await lookup(owner, []).expect(400);
      await lookup(owner, ['not-a-uuid']).expect(400);
      await lookup(
        owner,
        Array.from({ length: 11 }, () => randomUUID()),
      ).expect(400);
    } finally {
      await internalApp.close();
    }
  });

  it('keeps tagged capture idempotent and isolates accounts within and across tenants', async () => {
    const owner = createTestAccount('owner');
    const otherAccounts = [
      { token: 'other-tenant', ...createTestAccount('other-tenant') },
      { token: 'same-tenant', ...createTestAccount('same-tenant', owner.tenantId) },
    ];
    const payload = {
      entryType: 'note',
      content: 'One capture',
      idempotencyKey: 'retry-test',
      tags: ['external-owner'],
    };
    const capture = () =>
      request(app.getHttpServer()).post('/v1/memories').set('Authorization', 'Bearer owner').send(payload).expect(201);

    const first = await capture();
    const retry = await capture();
    expect(retry.body).toEqual(first.body);
    expect(await prisma.entry.count()).toBe(1);
    const listing = await request(app.getHttpServer())
      .get('/v1/memories')
      .set('Authorization', 'Bearer owner')
      .expect(200);
    expect(listing.body.items).toEqual([expect.objectContaining({ id: first.body.id, tags: payload.tags })]);
    for (const { token } of otherAccounts) {
      await request(app.getHttpServer())
        .get('/v1/memories')
        .set('Authorization', `Bearer ${token}`)
        .set('x-tenant-id', owner.tenantId)
        .set('x-user-id', owner.userId)
        .expect(200, { items: [] });
    }

    testCredits.charge.mockClear();
    testCredits.refund.mockClear();
    const internalModule = await Test.createTestingModule({
      imports: [AppModule.forProfile('lambda-web-internal')],
    })
      .overrideProvider(EmbeddingService)
      .useValue({ embedText: jest.fn().mockResolvedValue(inlineVector) })
      .compile();
    const internalApp = internalModule.createNestApplication();
    configureHttp(internalApp, 'lambda-web-internal');
    await internalApp.init();
    try {
      const search = ({ tenantId, userId }: typeof owner) =>
        request(internalApp.getHttpServer())
          .post('/internal/v1/memories/search')
          .set('x-tenant-id', tenantId)
          .set('x-user-id', userId)
          .send({ query: payload.content })
          .expect(201);
      const ownerResults = await search(owner);
      expect(ownerResults.body.results).toEqual([expect.objectContaining({ id: first.body.id })]);
      for (const account of otherAccounts) {
        expect((await search(account)).body.results).toEqual([]);
      }

      const sessionId = 'bc3f3a60-46fd-4ba6-b208-51868e296d63';
      const summaryText = 'Saved conversation summary';
      const summary = await request(internalApp.getHttpServer())
        .post('/internal/v1/memories')
        .set('x-tenant-id', owner.tenantId)
        .set('x-user-id', owner.userId)
        .send({ entryType: 'conversation_summary', content: summaryText, idempotencyKey: sessionId })
        .expect(201);
      const lookup = ({ tenantId, userId }: typeof owner) =>
        request(internalApp.getHttpServer())
          .post('/internal/v1/memories/summary-by-session')
          .set('x-tenant-id', tenantId)
          .set('x-user-id', userId)
          .send({ sessionId });
      await lookup(owner).expect(200, { summary: { summaryId: summary.body.id, summaryText, references: [] } });
      for (const account of otherAccounts) await lookup(account).expect(200, { summary: null });
      expect(testCredits.charge).not.toHaveBeenCalled();
      expect(testCredits.refund).not.toHaveBeenCalled();
    } finally {
      await internalApp.close();
    }
  });

  it('rejects unauthenticated external search requests without charging or embedding', async () => {
    await request(app.getHttpServer()).post('/v1/memories/search').send({ query: 'travel plans' }).expect(401);
    await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer unknown-firebase-user')
      .send({ query: 'travel plans' })
      .expect(401);

    expect(testCredits.charge).not.toHaveBeenCalled();
    expect(testCredits.refund).not.toHaveBeenCalled();
    expect(jest.mocked(app.get(EmbeddingService).embedText)).not.toHaveBeenCalled();
  });

  it('rejects invalid external search payloads before charging or embedding', async () => {
    const token = 'firebase-search-validation';
    createTestAccount(token);
    const invalidPayloads = [
      {},
      { query: '' },
      { query: '   ' },
      { query: 123 },
      { query: 'a'.repeat(2001) },
      { query: 'valid', topK: 0 },
      { query: 'valid', topK: 51 },
      { query: 'valid', topK: 1.5 },
      { query: 'valid', topK: '5' },
      { query: 'valid', filters: { entryType: 'note' } },
      { query: 'valid', extra: true },
    ];

    for (const payload of invalidPayloads) {
      await request(app.getHttpServer())
        .post('/v1/memories/search')
        .set('Authorization', `Bearer ${token}`)
        .send(payload)
        .expect(400);
    }

    expect(testCredits.charge).not.toHaveBeenCalled();
    expect(testCredits.refund).not.toHaveBeenCalled();
    expect(jest.mocked(app.get(EmbeddingService).embedText)).not.toHaveBeenCalled();
  });

  it('charges one Note credit per external search and returns only the caller memories across all entry types', async () => {
    const owner = createTestAccount('search-owner');
    const otherTenant = createTestAccount('search-other-tenant');
    const sameTenantOtherUser = createTestAccount('search-same-tenant', owner.tenantId);
    const note = await seedMemory(owner, 'note', 'Trip to Kyoto');
    const reflection = await seedMemory(owner, 'self_talk', 'I felt calm on the train to Kyoto');
    const summary = await seedMemory(owner, 'conversation_summary', 'Summary about the Kyoto travel plan');
    const foreignTenant = await seedMemory(otherTenant, 'self_talk', 'Other tenant Kyoto memory');
    const foreignUser = await seedMemory(sameTenantOtherUser, 'self_talk', 'Other user Kyoto memory');

    const response = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-owner')
      .send({ query: 'Kyoto travel' })
      .expect(200);

    expect(response.body.results).toHaveLength(3);
    expect(response.body.results.map((result: { id: string }) => result.id).sort()).toEqual(
      [note.id, reflection.id, summary.id].sort(),
    );
    expect(response.body.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: note.id, entryType: 'note', content: 'Trip to Kyoto' }),
        expect.objectContaining({
          id: reflection.id,
          entryType: 'self_talk',
          content: 'I felt calm on the train to Kyoto',
        }),
        expect.objectContaining({
          id: summary.id,
          entryType: 'conversation_summary',
          content: 'Summary about the Kyoto travel plan',
        }),
      ]),
    );
    expect(testCredits.charge).toHaveBeenCalledTimes(1);
    expect(testCredits.charge).toHaveBeenCalledWith(owner, 'capture');
    expect(testCredits.refund).not.toHaveBeenCalled();
    expect(jest.mocked(app.get(EmbeddingService).embedText)).toHaveBeenCalledWith('Kyoto travel');

    const limited = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-owner')
      .send({ query: 'Kyoto travel', topK: 1 })
      .expect(200);

    expect(limited.body.results).toHaveLength(1);
    expect(testCredits.charge).toHaveBeenCalledTimes(2);

    const otherTenantResponse = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-other-tenant')
      .send({ query: 'Kyoto travel' })
      .expect(200);
    expect(otherTenantResponse.body.results.map((result: { id: string }) => result.id)).toEqual([foreignTenant.id]);

    const sameTenantResponse = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-same-tenant')
      .send({ query: 'Kyoto travel' })
      .expect(200);
    expect(sameTenantResponse.body.results.map((result: { id: string }) => result.id)).toEqual([foreignUser.id]);
  });

  it('keeps the Note credit when a external search returns zero results', async () => {
    const owner = createTestAccount('search-zero-results');
    const storedVector = axisVector(0);
    const oppositeVector = storedVector.map((value) => -value);
    await seedMemory(owner, 'note', 'Trip to Kyoto', storedVector);
    jest.mocked(app.get(EmbeddingService).embedText).mockResolvedValue(oppositeVector);

    const response = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-zero-results')
      .send({ query: 'unmatched phrase', topK: 20 })
      .expect(200);

    expect(response.body).toEqual({ results: [] });
    expect(testCredits.charge).toHaveBeenCalledWith(owner, 'capture');
    expect(testCredits.refund).not.toHaveBeenCalled();
  });

  it('filters vector results below MIN_SEARCH_SCORE for external and internal search', async () => {
    const owner = createTestAccount('search-min-score');
    const lowSimilarityVector = axisVector(0).map((_, index) =>
      index === 0 ? 0.13 : index === 1 ? Math.sqrt(1 - 0.13 ** 2) : 0,
    );
    await seedMemory(owner, 'note', 'Unrelated content', axisVector(0));
    jest.mocked(app.get(EmbeddingService).embedText).mockResolvedValue(lowSimilarityVector);

    const externalResponse = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-min-score')
      .send({ query: 'distant words', topK: 20 })
      .expect(200);

    expect(externalResponse.body).toEqual({ results: [] });
    expect(testCredits.charge).toHaveBeenCalledWith(owner, 'capture');
    expect(testCredits.refund).not.toHaveBeenCalled();

    const internalModule = await Test.createTestingModule({
      imports: [AppModule.forProfile('lambda-web-internal')],
    })
      .overrideProvider(EmbeddingService)
      .useValue({ embedText: jest.fn().mockResolvedValue(lowSimilarityVector) })
      .compile();
    const internalApp = internalModule.createNestApplication();
    configureHttp(internalApp, 'lambda-web-internal');
    await internalApp.init();
    try {
      const internalResponse = await request(internalApp.getHttpServer())
        .post('/internal/v1/memories/search')
        .set('x-tenant-id', owner.tenantId)
        .set('x-user-id', owner.userId)
        .send({ query: 'distant words', topK: 20 })
        .expect(201);

      expect(internalResponse.body).toEqual({ results: [] });
    } finally {
      await internalApp.close();
    }
  });

  it('refunds the Note credit when embedding is unavailable and returns keyword fallback results', async () => {
    const owner = createTestAccount('search-embedding-fallback');
    await seedMemory(owner, 'note', 'I felt calm today', axisVector(0));
    jest
      .mocked(app.get(EmbeddingService).embedText)
      .mockRejectedValueOnce(new EmbeddingUnavailableError('Provider unavailable'));

    const response = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-embedding-fallback')
      .send({ query: 'calm', topK: 20 })
      .expect(200);

    expect(response.body.results).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        entryType: 'note',
        content: 'I felt calm today',
      }),
    ]);
    expect(testCredits.charge).toHaveBeenCalledWith(owner, 'capture');
    expect(testCredits.refund).toHaveBeenCalledWith(owner, 'note-charge');
  });

  it('refunds the Note credit when external search fails unexpectedly after charging', async () => {
    const owner = createTestAccount('search-unexpected-failure');
    await seedMemory(owner, 'note', 'Trip to Kyoto', axisVector(0));
    jest.mocked(app.get(EmbeddingService).embedText).mockResolvedValue(axisVector(0));
    const searchSpy = jest
      .spyOn(app.get(MemoriesRepository), 'searchByVector')
      .mockRejectedValueOnce(new Error('Search unavailable'));

    await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-unexpected-failure')
      .send({ query: 'Kyoto', topK: 20 })
      .expect(500);

    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(testCredits.charge).toHaveBeenCalledWith(owner, 'capture');
    expect(testCredits.refund).toHaveBeenCalledWith(owner, 'note-charge');
  });

  it('returns 429 for insufficient Note credits without calling the embedding API', async () => {
    createTestAccount('search-insufficient-credits');
    const insufficientCredits = {
      code: 'INSUFFICIENT_CREDITS',
      creditType: 'note',
      noteRemaining: 0,
      askRemaining: 3,
      resetsAt: '2026-12-23T00:00:00.000Z',
    };
    testCredits.charge.mockRejectedValueOnce(new HttpException(insufficientCredits, 429));

    const response = await request(app.getHttpServer())
      .post('/v1/memories/search')
      .set('Authorization', 'Bearer search-insufficient-credits')
      .send({ query: 'Kyoto', topK: 20 })
      .expect(429);

    expect(response.body).toEqual(insufficientCredits);
    expect(jest.mocked(app.get(EmbeddingService).embedText)).not.toHaveBeenCalled();
    expect(testCredits.refund).not.toHaveBeenCalled();
  });

  it('returns 503 without writing an entry when embeddings are unavailable', async () => {
    createTestAccount('firebase-user-timeout');
    jest
      .mocked(app.get(EmbeddingService).embedText)
      .mockRejectedValueOnce(new EmbeddingUnavailableError('Provider timed out'));

    await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-user-timeout')
      .send({ entryType: 'note', content: 'Capture interrupted by timeout' })
      .expect(503);

    expect(await prisma.entry.count()).toBe(0);
    expect(await prisma.entryEmbedding.count()).toBe(0);
    expect(await prisma.outboxEvent.count()).toBe(0);
  });

  it('rejects external calendar_event creation without charging or embedding', async () => {
    createTestAccount('firebase-calendar-external');
    testCredits.charge.mockClear();
    testCredits.refund.mockClear();
    jest.mocked(app.get(EmbeddingService).embedText).mockClear();

    await request(app.getHttpServer())
      .post('/v1/memories')
      .set('Authorization', 'Bearer firebase-calendar-external')
      .send({ entryType: 'calendar_event', content: 'Not allowed for external capture' })
      .expect(400);

    expect(testCredits.charge).not.toHaveBeenCalled();
    expect(testCredits.refund).not.toHaveBeenCalled();
    expect(jest.mocked(app.get(EmbeddingService).embedText)).not.toHaveBeenCalled();
    expect(await prisma.entry.count()).toBe(0);
  });

  it('creates, updates, and deletes calendar_event memories through scoped internal routes', async () => {
    const owner = createTestAccount('calendar-owner');
    const otherTenant = createTestAccount('calendar-other-tenant');
    const sameTenantOtherUser = createTestAccount('calendar-same-tenant', owner.tenantId);
    const accountHeaders = (account: { tenantId: string; userId: string }) => ({
      'x-tenant-id': account.tenantId,
      'x-user-id': account.userId,
    });

    const initialVector = axisVector(3);
    const updatedVector = axisVector(4);
    const createdContent = 'Project review\nWhen: Tuesday, 29 December 2026, 10:00–11:00 (Europe/Berlin)';
    const updatedContent = 'Project review (moved)\nWhen: Wednesday, 30 December 2026, 10:00–11:00 (Europe/Berlin)';
    const createBody = {
      entryType: 'calendar_event',
      content: createdContent,
      occurredAt: '2026-12-29T09:00:00.000Z',
      sourceReferences: ['https://calendar.google.com/old-event'],
      idempotencyKey: 'calendar:owner-test-1',
    };
    const updateBody = {
      content: updatedContent,
      occurredAt: '2026-12-30T09:00:00.000Z',
      sourceReferences: ['https://calendar.google.com/new-event'],
    };
    const embedText = jest.fn(async (text: string) => {
      if (text === updatedContent || text === 'Updated calendar') return updatedVector;
      return initialVector;
    });

    const internalModule = await Test.createTestingModule({
      imports: [AppModule.forProfile('lambda-web-internal')],
    })
      .overrideProvider(EmbeddingService)
      .useValue({ embedText })
      .compile();
    const internalApp = internalModule.createNestApplication();
    configureHttp(internalApp, 'lambda-web-internal');
    await internalApp.init();

    try {
      testCredits.charge.mockClear();
      testCredits.refund.mockClear();

      const created = await request(internalApp.getHttpServer())
        .post('/internal/v1/memories')
        .set(accountHeaders(owner))
        .send(createBody)
        .expect(201);
      const memoryId = created.body.id as string;
      expect(memoryId).toEqual(expect.any(String));
      expect(embedText).toHaveBeenCalledTimes(1);
      expect(embedText).toHaveBeenCalledWith(createdContent);

      const stored = await prisma.entry.findUniqueOrThrow({ where: { id: memoryId } });
      expect(stored).toMatchObject({
        entryType: 'calendar_event',
        content: createdContent,
        idempotencyKey: createBody.idempotencyKey,
        sourceReferences: createBody.sourceReferences,
      });
      expect(stored.occurredAt.toISOString()).toBe(createBody.occurredAt);

      for (const account of [otherTenant, sameTenantOtherUser]) {
        await request(internalApp.getHttpServer())
          .put(`/internal/v1/memories/${memoryId}`)
          .set(accountHeaders(account))
          .send(updateBody)
          .expect(404);
      }
      await request(internalApp.getHttpServer())
        .put(`/internal/v1/memories/${memoryId}`)
        .set(accountHeaders(owner))
        .send({ ...updateBody, entryType: 'note' })
        .expect(400);
      await request(internalApp.getHttpServer())
        .put(`/internal/v1/memories/${randomUUID()}`)
        .set(accountHeaders(owner))
        .send(updateBody)
        .expect(404);
      await request(internalApp.getHttpServer())
        .put('/internal/v1/memories/not-a-uuid')
        .set(accountHeaders(owner))
        .send(updateBody)
        .expect(400);

      expect(embedText).toHaveBeenCalledTimes(1);
      expect(await prisma.entry.findUniqueOrThrow({ where: { id: memoryId } })).toMatchObject({
        content: createdContent,
        sourceReferences: createBody.sourceReferences,
      });

      const updated = await request(internalApp.getHttpServer())
        .put(`/internal/v1/memories/${memoryId}`)
        .set(accountHeaders(owner))
        .send(updateBody)
        .expect(200);
      expect(updated.body).toEqual({ id: memoryId });
      expect(embedText).toHaveBeenCalledTimes(2);
      expect(embedText).toHaveBeenLastCalledWith(updatedContent);

      const storedUpdate = await prisma.entry.findUniqueOrThrow({ where: { id: memoryId } });
      expect(storedUpdate).toMatchObject({
        entryType: 'calendar_event',
        content: updatedContent,
        idempotencyKey: createBody.idempotencyKey,
        sourceReferences: updateBody.sourceReferences,
      });
      expect(storedUpdate.occurredAt.toISOString()).toBe(updateBody.occurredAt);
      expect(storedUpdate.createdAt.toISOString()).toBe(stored.createdAt.toISOString());

      const updatedVectorLiteral = `[${updatedVector.join(',')}]`;
      const embeddings = await prisma.$queryRaw<Array<{ model: string; similarity: number }>>`
        SELECT model, 1 - (embedding <=> ${updatedVectorLiteral}::vector) AS similarity
        FROM entry_embeddings
        WHERE entry_id = ${memoryId}::uuid
      `;
      expect(embeddings).toHaveLength(1);
      expect(embeddings[0]?.model).toBe('text-embedding-3-small');
      expect(Number(embeddings[0]?.similarity)).toBeCloseTo(1, 5);

      const listing = await request(app.getHttpServer())
        .get('/v1/memories')
        .set('Authorization', 'Bearer calendar-owner')
        .expect(200);
      expect(listing.body.items).toEqual([
        expect.objectContaining({ id: memoryId, entryType: 'calendar_event', content: updatedContent }),
      ]);

      const filteredSearch = await request(internalApp.getHttpServer())
        .post('/internal/v1/memories/search')
        .set(accountHeaders(owner))
        .send({ query: 'Updated calendar', topK: 5, filters: { entryType: 'calendar_event' } })
        .expect(201);
      expect(filteredSearch.body.results).toEqual([
        expect.objectContaining({ id: memoryId, entryType: 'calendar_event', content: updatedContent }),
      ]);

      const excludedSearch = await request(internalApp.getHttpServer())
        .post('/internal/v1/memories/search')
        .set(accountHeaders(owner))
        .send({ query: 'Updated calendar', topK: 5, filters: { entryType: 'note' } })
        .expect(201);
      expect(excludedSearch.body.results).toEqual([]);

      for (const account of [otherTenant, sameTenantOtherUser]) {
        await request(internalApp.getHttpServer())
          .delete(`/internal/v1/memories/${memoryId}`)
          .set(accountHeaders(account))
          .expect(404);
      }
      expect(await prisma.entry.findUnique({ where: { id: memoryId } })).not.toBeNull();

      await request(internalApp.getHttpServer())
        .delete(`/internal/v1/memories/${memoryId}`)
        .set(accountHeaders(owner))
        .expect(204);
      expect(await prisma.entry.findUnique({ where: { id: memoryId } })).toBeNull();
      expect(await prisma.entryEmbedding.findUnique({ where: { entryId: memoryId } })).toBeNull();
      await request(internalApp.getHttpServer())
        .delete(`/internal/v1/memories/${memoryId}`)
        .set(accountHeaders(owner))
        .expect(404);

      expect(testCredits.charge).not.toHaveBeenCalled();
      expect(testCredits.refund).not.toHaveBeenCalled();
    } finally {
      await internalApp.close();
    }
  });
});
