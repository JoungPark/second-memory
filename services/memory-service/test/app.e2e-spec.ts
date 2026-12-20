import { INestApplication } from '@nestjs/common';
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

  beforeEach(async () => {
    process.env.EMBEDDING_STORAGE_MODE = 'inline';
    await resetDatabase();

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
  });

  afterEach(async () => {
    await app.close();
    delete process.env.EMBEDDING_STORAGE_MODE;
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
    } finally {
      await internalApp.close();
    }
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
});
