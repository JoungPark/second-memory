import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AskEndResponse,
  CreateInternalMemoryRequest,
  CreateMemoryRequest,
  CreateMemoryResponse,
  EntryType,
  ListMemoriesQuery,
  ListMemoriesResponse,
  MemoryContextItem,
  RequestContext,
  SearchMemoriesRequest,
  SearchMemoriesResponse,
  SearchMemoryResult,
  UpdateInternalMemoryRequest,
  UpdateInternalMemoryResponse,
} from '@second-memory/shared-types';
import { Prisma } from '../../prisma/generated';
import { PrismaService } from '../database/prisma.service';
import { EntryEmbeddingStore } from '../embedding/entry-embedding.store';

interface VectorSearchRow {
  id: string;
  entry_type: string;
  content: string;
  occurred_at: Date;
  score: number;
}

interface MemoryWriteResult {
  memory: CreateMemoryResponse;
  created: boolean;
}

interface VectorSearchOptions {
  excludeEntryId?: string;
  minScore?: number;
}

export class MemoryWriteRejectedError extends Error {
  constructor(readonly originalError: unknown) {
    super('Memory write failed before commit');
  }
}

@Injectable()
export class MemoriesRepository {
  private readonly minVectorScore: number;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly entryEmbeddingStore: EntryEmbeddingStore,
  ) {
    const configured = this.configService.get<number>('search.minScore', 0.35);
    this.minVectorScore = Math.min(Math.max(configured, 0), 1);
  }

  async create(
    context: RequestContext,
    request: CreateMemoryRequest | CreateInternalMemoryRequest,
    embedding?: { vector: number[]; model: string },
  ): Promise<MemoryWriteResult> {
    const now = new Date();
    const occurredAt = request.occurredAt ? new Date(request.occurredAt) : now;
    const tags = 'tags' in request ? (request.tags ?? []) : [];
    const sourceReferences = 'sourceReferences' in request ? (request.sourceReferences ?? []) : [];

    let readyToCommit = false;
    try {
      if (request.idempotencyKey) {
        const existing = await this.findByIdempotencyKey(context, request.idempotencyKey);
        if (existing) return { memory: existing, created: false };
      }
      const entry = await this.prisma.$transaction(async (tx) => {
        const created = await tx.entry.create({
          data: {
            tenantId: context.tenantId,
            userId: context.userId,
            entryType: request.entryType,
            content: request.content,
            occurredAt,
            idempotencyKey: request.idempotencyKey,
            sourceReferences,
          },
        });

        if (tags.length > 0) {
          await this.attachTags(tx, context.tenantId, created.id, tags);
        }

        if (embedding) {
          await this.entryEmbeddingStore.store(tx, created.id, embedding.vector, embedding.model);
        } else {
          await tx.outboxEvent.create({
            data: {
              aggregateId: created.id,
              eventType: 'entry.created',
              payload: {
                entryId: created.id,
                tenantId: context.tenantId,
                userId: context.userId,
                content: created.content,
              },
            },
          });
        }

        readyToCommit = true;
        return created;
      });

      return { memory: { id: entry.id, createdAt: entry.createdAt.toISOString() }, created: true };
    } catch (error) {
      if (request.idempotencyKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.findByIdempotencyKey(context, request.idempotencyKey).catch(() => undefined);
        if (existing) {
          return { memory: existing, created: false };
        }
      }

      if (!readyToCommit) throw new MemoryWriteRejectedError(error);
      throw error;
    }
  }

  async findOwnedId(context: RequestContext, memoryId: string): Promise<string | undefined> {
    const entry = await this.prisma.entry.findFirst({
      where: {
        id: memoryId,
        tenantId: context.tenantId,
        userId: context.userId,
      },
      select: { id: true },
    });
    return entry?.id;
  }

  async update(
    context: RequestContext,
    memoryId: string,
    request: UpdateInternalMemoryRequest,
    embedding: { vector: number[]; model: string },
  ): Promise<UpdateInternalMemoryResponse | undefined> {
    const data: Prisma.EntryUpdateInput = {
      content: request.content,
      ...(request.occurredAt !== undefined ? { occurredAt: new Date(request.occurredAt) } : {}),
      ...(request.sourceReferences !== undefined ? { sourceReferences: request.sourceReferences } : {}),
    };

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.entry.findFirst({
        where: {
          id: memoryId,
          tenantId: context.tenantId,
          userId: context.userId,
        },
        select: { id: true },
      });
      if (!existing) return undefined;

      await tx.entry.update({
        where: { id: existing.id },
        data,
      });
      await this.entryEmbeddingStore.store(tx, existing.id, embedding.vector, embedding.model);
      return { id: existing.id };
    });
  }

  async delete(context: RequestContext, memoryId: string): Promise<boolean> {
    const result = await this.prisma.entry.deleteMany({
      where: {
        id: memoryId,
        tenantId: context.tenantId,
        userId: context.userId,
      },
    });
    return result.count > 0;
  }

  async list(context: RequestContext, query: ListMemoriesQuery): Promise<ListMemoriesResponse> {
    const pageSize = Math.min(Math.max(query.pageSize ?? 10, 1), 100);
    const where = this.buildListWhere(context, query);

    if (query.cursor) {
      const cursorEntry = await this.prisma.entry.findFirst({
        where: {
          id: query.cursor,
          tenantId: context.tenantId,
          userId: context.userId,
        },
        select: {
          id: true,
          occurredAt: true,
        },
      });

      if (cursorEntry) {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          {
            OR: [
              { occurredAt: { lt: cursorEntry.occurredAt } },
              {
                occurredAt: cursorEntry.occurredAt,
                id: { lt: cursorEntry.id },
              },
            ],
          },
        ];
      }
    }

    const entries = await this.prisma.entry.findMany({
      where,
      include: {
        entryTags: {
          include: {
            tag: true,
          },
        },
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
    });

    const hasMore = entries.length > pageSize;
    const page = hasMore ? entries.slice(0, pageSize) : entries;
    const nextCursor = hasMore ? page[page.length - 1]?.id : undefined;

    return {
      items: page.map((entry) => ({
        id: entry.id,
        entryType: entry.entryType as EntryType,
        content: entry.content,
        occurredAt: entry.occurredAt.toISOString(),
        createdAt: entry.createdAt.toISOString(),
        tags: this.mapTags(entry.entryTags),
      })),
      nextCursor,
    };
  }

  async searchByVector(
    context: RequestContext,
    request: SearchMemoriesRequest,
    queryVector: number[],
    options: VectorSearchOptions = {},
  ): Promise<SearchMemoryResult[]> {
    const topK = Math.min(Math.max(request.topK ?? 5, 1), 50);
    const vectorLiteral = this.formatVectorLiteral(queryVector);
    const filterClauses = this.buildVectorFilterClauses(request);
    const minScore = options.minScore === undefined ? this.minVectorScore : Math.min(Math.max(options.minScore, 0), 1);
    const exclusionClause = options.excludeEntryId
      ? Prisma.sql`AND e.id <> ${options.excludeEntryId}::uuid`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<VectorSearchRow[]>`
      SELECT
        e.id,
        e.entry_type,
        e.content,
        e.occurred_at,
        1 - (ee.embedding <=> ${vectorLiteral}::vector) AS score
      FROM entries e
      INNER JOIN entry_embeddings ee ON ee.entry_id = e.id
      WHERE e.tenant_id = ${context.tenantId}::uuid
        AND e.user_id = ${context.userId}::uuid
        AND (1 - (ee.embedding <=> ${vectorLiteral}::vector)) >= ${minScore}
        ${filterClauses}
        ${exclusionClause}
      ORDER BY ee.embedding <=> ${vectorLiteral}::vector
      LIMIT ${topK}
    `;

    return rows.map((row) => ({
      id: row.id,
      entryType: row.entry_type as EntryType,
      content: row.content,
      occurredAt: row.occurred_at.toISOString(),
      score: Number(row.score),
    }));
  }

  async findByIds(context: RequestContext, ids: string[]): Promise<MemoryContextItem[]> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return [];

    const entries = await this.prisma.entry.findMany({
      where: {
        tenantId: context.tenantId,
        userId: context.userId,
        id: { in: uniqueIds },
      },
      select: {
        id: true,
        entryType: true,
        content: true,
        occurredAt: true,
      },
    });
    const byId = new Map(entries.map((entry) => [entry.id, entry]));

    return uniqueIds.flatMap((id) => {
      const entry = byId.get(id);
      return entry
        ? [
            {
              id: entry.id,
              entryType: entry.entryType as EntryType,
              content: entry.content,
              occurredAt: entry.occurredAt.toISOString(),
            },
          ]
        : [];
    });
  }

  async searchByKeyword(context: RequestContext, request: SearchMemoriesRequest): Promise<SearchMemoriesResponse> {
    const topK = Math.min(Math.max(request.topK ?? 5, 1), 50);
    const normalizedQuery = request.query.trim().toLowerCase();
    const where = this.buildSearchWhere(context, request);
    where.content = {
      contains: normalizedQuery,
      mode: 'insensitive',
    };

    const entries = await this.prisma.entry.findMany({
      where,
      select: {
        id: true,
        entryType: true,
        content: true,
        occurredAt: true,
      },
    });

    const results = entries
      .map((entry) => ({
        id: entry.id,
        entryType: entry.entryType as EntryType,
        content: entry.content,
        occurredAt: entry.occurredAt.toISOString(),
        score: this.scoreMemory(entry.content, normalizedQuery),
      }))
      .sort((left, right) => right.score - left.score)
      .slice(0, topK);

    return { results };
  }

  private buildVectorFilterClauses(request: SearchMemoriesRequest): Prisma.Sql {
    const filters = request.filters;
    const clauses: Prisma.Sql[] = [];

    if (filters?.entryType) {
      clauses.push(Prisma.sql`AND e.entry_type = ${filters.entryType}`);
    }

    if (filters?.from) {
      clauses.push(Prisma.sql`AND e.occurred_at >= ${new Date(filters.from)}`);
    }

    if (filters?.to) {
      clauses.push(Prisma.sql`AND e.occurred_at <= ${new Date(filters.to)}`);
    }

    if (clauses.length === 0) {
      return Prisma.empty;
    }

    return Prisma.join(clauses, ' ');
  }

  private formatVectorLiteral(vector: number[]): string {
    return `[${vector.join(',')}]`;
  }

  async findByIdempotencyKey(
    context: RequestContext,
    idempotencyKey: string,
  ): Promise<CreateMemoryResponse | undefined> {
    const entry = await this.prisma.entry.findUnique({
      where: {
        tenantId_userId_idempotencyKey: {
          tenantId: context.tenantId,
          userId: context.userId,
          idempotencyKey,
        },
      },
      select: {
        id: true,
        createdAt: true,
      },
    });

    if (!entry) {
      return undefined;
    }

    return {
      id: entry.id,
      createdAt: entry.createdAt.toISOString(),
    };
  }

  async findSummaryBySession(context: RequestContext, sessionId: string): Promise<AskEndResponse | null> {
    const entry = await this.prisma.entry.findFirst({
      where: {
        tenantId: context.tenantId,
        userId: context.userId,
        idempotencyKey: sessionId,
        entryType: 'conversation_summary',
      },
      select: { id: true, content: true, sourceReferences: true },
    });
    return entry ? { summaryId: entry.id, summaryText: entry.content, references: entry.sourceReferences } : null;
  }

  private buildListWhere(context: RequestContext, query: ListMemoriesQuery): Prisma.EntryWhereInput {
    const where: Prisma.EntryWhereInput = {
      tenantId: context.tenantId,
      userId: context.userId,
    };

    if (query.entryType) {
      where.entryType = query.entryType;
    }

    if (query.from || query.to) {
      where.occurredAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      };
    }

    if (query.keyword) {
      where.content = {
        contains: query.keyword,
        mode: 'insensitive',
      };
    }

    return where;
  }

  private buildSearchWhere(context: RequestContext, request: SearchMemoriesRequest): Prisma.EntryWhereInput {
    const where: Prisma.EntryWhereInput = {
      tenantId: context.tenantId,
      userId: context.userId,
    };
    const filters = request.filters;

    if (!filters) {
      return where;
    }

    if (filters.entryType) {
      where.entryType = filters.entryType;
    }

    if (filters.from || filters.to) {
      where.occurredAt = {
        ...(filters.from ? { gte: new Date(filters.from) } : {}),
        ...(filters.to ? { lte: new Date(filters.to) } : {}),
      };
    }

    return where;
  }

  private async attachTags(
    tx: Prisma.TransactionClient,
    tenantId: string,
    entryId: string,
    tags: string[],
  ): Promise<void> {
    for (const name of tags) {
      const tag = await tx.tag.upsert({
        where: {
          tenantId_name: {
            tenantId,
            name,
          },
        },
        create: {
          tenantId,
          name,
        },
        update: {},
      });

      await tx.entryTag.create({
        data: {
          entryId,
          tagId: tag.id,
        },
      });
    }
  }

  private mapTags(entryTags: Array<{ tag: { name: string } }>): string[] | undefined {
    const tags = entryTags.map((entryTag) => entryTag.tag.name);
    return tags.length > 0 ? tags : undefined;
  }

  private scoreMemory(content: string, query: string): number {
    const normalizedContent = content.toLowerCase();

    if (normalizedContent === query) {
      return 1;
    }

    if (normalizedContent.includes(query)) {
      return query.length / normalizedContent.length;
    }

    return 0;
  }
}
