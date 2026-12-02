import { Prisma } from '../../../prisma/generated';
import type { IdentityRecord, TenantRecord } from '../identity-record';
import { IdentityPrismaService } from '../postgres/identity-prisma.service';
import {
  identityColumns,
  tenantColumns,
  toIdentity,
  toTenant,
  type IdentityRow,
  type TenantRow,
} from '../postgres/identity-query';

const PAGE_SIZE = 100;

export class PostgresIdentityCopy {
  constructor(private readonly prisma: IdentityPrismaService) {}

  async *tenants(): AsyncGenerator<TenantRecord> {
    let after: string | undefined;
    do {
      const rows: TenantRow[] = await this.prisma.$queryRaw<TenantRow[]>`
        SELECT ${tenantColumns} FROM tenants t
        ${after ? Prisma.sql`WHERE t.id > ${after}::uuid` : Prisma.empty}
        ORDER BY t.id LIMIT ${PAGE_SIZE}
      `;
      yield* rows.map(toTenant);
      after = rows.length === PAGE_SIZE ? rows.at(-1)?.tenantId : undefined;
    } while (after);
  }

  async *identities(): AsyncGenerator<IdentityRecord> {
    let after: string | undefined;
    do {
      const rows: IdentityRow[] = await this.prisma.$queryRaw<IdentityRow[]>`
        SELECT ${identityColumns} FROM users u JOIN tenants t ON t.id = u.tenant_id
        ${after ? Prisma.sql`WHERE u.id > ${after}::uuid` : Prisma.empty}
        ORDER BY u.id LIMIT ${PAGE_SIZE}
      `;
      yield* rows.map(toIdentity);
      after = rows.length === PAGE_SIZE ? rows.at(-1)?.userId : undefined;
    } while (after);
  }

  readOwnerReferences(): Promise<{ userId: string | null; tenantId: string }[]> {
    return this.prisma.$queryRaw`
      SELECT DISTINCT user_id AS "userId", tenant_id AS "tenantId" FROM entries
      UNION ALL
      SELECT DISTINCT NULL::uuid AS "userId", tenant_id AS "tenantId" FROM tags
    `;
  }
}
