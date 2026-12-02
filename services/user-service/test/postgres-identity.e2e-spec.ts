import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { randomUUID } from 'node:crypto';
import { IdentityBackfill } from '../src/identity/backfill/identity-backfill';
import { PostgresIdentityCopy } from '../src/identity/backfill/postgres-copy';
import { DynamoIdentityStore } from '../src/identity/dynamodb/dynamo-identity-store';
import { identityItems, tenantItem } from '../src/identity/dynamodb/identity-item';
import type { IdentityRecord } from '../src/identity/identity-record';
import { IdentityPrismaService } from '../src/identity/postgres/identity-prisma.service';
import { UsersRepository } from '../src/identity/postgres/users.repository';
import { UsersService } from '../src/identity/users.service';

describe('PostgreSQL identity adapter', () => {
  let prisma: IdentityPrismaService;
  const fixtureUsers = new Set<string>();
  const fixtureTenants = new Set<string>();

  beforeAll(() => {
    const url = process.env.MEMORY_E2E_DATABASE_URL;
    if (!url) {
      throw new Error('Set MEMORY_E2E_DATABASE_URL to a migrated disposable PostgreSQL database.');
    }
    prisma = new IdentityPrismaService({ datasourceUrl: url });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.$transaction([
        prisma.user.deleteMany({ where: { firebaseUid: { in: [...fixtureUsers] } } }),
        prisma.tenant.deleteMany({ where: { id: { in: [...fixtureTenants] } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });

  it('resolves a legacy account to its existing user and tenant IDs', async () => {
    const firebaseUid = randomUUID();
    const tenantId = randomUUID();
    const userId = randomUUID();
    fixtureUsers.add(firebaseUid);
    fixtureTenants.add(tenantId);
    await prisma.user.create({
      data: {
        id: userId,
        firebaseUid,
        email: 'old@example.test',
        tenant: { create: { id: tenantId } },
      },
    });

    await expect(new UsersRepository(prisma).findLegacyIdentity(firebaseUid)).resolves.toMatchObject({
      account: { firebaseUid, tenantId, userId, email: 'old@example.test' },
      tenant: { tenantId },
    });
  });

  const endpoint = process.env.USER_TEST_DYNAMODB_ENDPOINT;
  const testCutover = endpoint ? it : it.skip;
  testCutover(
    'copies exact mappings and verifies Memory ownership after switching',
    async () => {
      const client = new DynamoDBClient({
        endpoint,
        region: 'us-east-1',
        credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
      });
      const table = `user-data-${randomUUID()}`;
      const dynamo = new DynamoIdentityStore(client, table);
      const repository = new UsersRepository(prisma);
      const users = new UsersService(repository, dynamo);
      const newJob = () => new IdentityBackfill(new PostgresIdentityCopy(prisma), dynamo);
      const entryId = randomUUID();
      const tagId = randomUUID();
      await client.send(
        new CreateTableCommand({
          TableName: table,
          BillingMode: 'PAY_PER_REQUEST',
          AttributeDefinitions: [
            { AttributeName: 'pk', AttributeType: 'S' },
            { AttributeName: 'sk', AttributeType: 'S' },
          ],
          KeySchema: [
            { AttributeName: 'pk', KeyType: 'HASH' },
            { AttributeName: 'sk', KeyType: 'RANGE' },
          ],
        }),
      );

      try {
        const tenantWithoutUsers = await prisma.tenant.create({ data: { name: '' } });
        fixtureTenants.add(tenantWithoutUsers.id);
        const preciseTenant = { tenantId: randomUUID(), name: '', createdAt: '2026-12-02T00:00:00.654321Z' };
        const precise: IdentityRecord = {
          account: {
            userId: randomUUID(),
            tenantId: preciseTenant.tenantId,
            firebaseUid: randomUUID(),
            createdAt: '2026-12-02T00:00:00.123456Z',
          },
          tenant: preciseTenant,
        };
        fixtureUsers.add(precise.account.firebaseUid);
        fixtureTenants.add(preciseTenant.tenantId);
        await prisma.$executeRaw`
          INSERT INTO tenants (id, name, created_at)
          VALUES (${preciseTenant.tenantId}::uuid, ${preciseTenant.name}, ${preciseTenant.createdAt}::timestamptz)
        `;
        const { userId: preciseUser, firebaseUid, createdAt } = precise.account;
        await prisma.$executeRaw`
          INSERT INTO users (id, tenant_id, firebase_uid, created_at)
          VALUES (${preciseUser}::uuid, ${preciseTenant.tenantId}::uuid, ${firebaseUid}, ${createdAt}::timestamptz)
        `;

        const dryRun = newJob();
        await expect(dryRun.run('dry-run')).resolves.toBe(true);
        expect(dryRun.counts.tenants.missing).toBeGreaterThan(0);
        await expect(newJob().run('verify')).resolves.toBe(false);
        await expect(newJob().run('apply')).resolves.toBe(true);
        await expect(dynamo.compareItems(identityItems(precise))).resolves.toBe('matching');
        const retry = newJob();
        await expect(retry.run('apply')).resolves.toBe(true);
        expect(retry.counts.tenants.copied + retry.counts.identities.copied).toBe(0);

        const lateUid = randomUUID();
        fixtureUsers.add(lateUid);
        const { id: lateUserId, tenantId: lateTenantId } = await prisma.user.create({
          data: { firebaseUid: lateUid, email: 'legacy@example.test', tenant: { create: {} } },
        });
        const late = { userId: lateUserId, tenantId: lateTenantId };
        fixtureTenants.add(late.tenantId);
        const newUid = randomUUID();
        fixtureUsers.add(newUid);

        const [imported, copied] = await Promise.all([
          users.findOrCreateByFirebaseUid(lateUid, 'changed@example.test'),
          newJob().run('apply'),
        ]);
        expect(imported).toEqual(late);
        expect(copied).toBe(true);

        const fresh = await Promise.all(Array.from({ length: 8 }, () => users.findOrCreateByFirebaseUid(newUid)));
        const { userId, tenantId } = fresh[0];
        fixtureTenants.add(tenantId);
        expect(fresh).toEqual(Array(8).fill({ userId, tenantId }));
        await expect(repository.findLegacyIdentity(newUid)).resolves.toBeUndefined();
        expect(await prisma.tenant.findUnique({ where: { id: tenantId } })).toBeNull();
        await prisma.$executeRaw`
        INSERT INTO entries (id, user_id, tenant_id, entry_type, content, occurred_at)
        VALUES (${entryId}::uuid, ${userId}::uuid, ${tenantId}::uuid, 'note', 'fixture', now())
      `;
        await prisma.$executeRaw`
        INSERT INTO tags (id, tenant_id, name) VALUES (${tagId}::uuid, ${tenantId}::uuid, 'fixture')
      `;
        const forwardVerify = newJob();
        await expect(forwardVerify.run('verify')).resolves.toBe(true);
        expect(forwardVerify.counts.entryOwners.matching).toBeGreaterThan(0);
        expect(forwardVerify.counts.tagTenants.matching).toBeGreaterThan(0);

        await expect(dynamo.ensureItems([tenantItem({ ...preciseTenant, name: 'conflict' })])).rejects.toThrow(
          'Identity records conflict',
        );
        await expect(users.findOrCreateByFirebaseUid(newUid)).resolves.toEqual({ userId, tenantId });
      } finally {
        await prisma.$executeRaw`DELETE FROM tags WHERE id = ${tagId}::uuid`;
        await prisma.$executeRaw`DELETE FROM entries WHERE id = ${entryId}::uuid`;
        try {
          await client.send(new DeleteTableCommand({ TableName: table }));
        } finally {
          dynamo.close();
        }
      }
    },
    30_000,
  );
});
