import { Prisma } from '../../../prisma/generated';
import type { AccountRecord, IdentityRecord, TenantRecord } from '../identity-record';

export type TenantRow = Omit<TenantRecord, 'name'> & { name: string | null };
export type AccountRow = Omit<AccountRecord, 'email'> & { email: string | null };
export type IdentityRow = AccountRow & { tenantName: string | null; tenantCreatedAt: string };

export const tenantColumns = Prisma.sql`
  t.id AS "tenantId", t.name,
  to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
`;

export const accountColumns = Prisma.sql`
  u.id AS "userId", u.tenant_id AS "tenantId", u.firebase_uid AS "firebaseUid", u.email,
  to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
`;

export const identityColumns = Prisma.sql`
  ${accountColumns}, t.name AS "tenantName",
  to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "tenantCreatedAt"
`;

export function toTenant(row: TenantRow): TenantRecord {
  return { ...row, name: row.name ?? undefined };
}

export function toAccount(row: AccountRow): AccountRecord {
  const { userId, tenantId, firebaseUid, email, createdAt } = row;
  return { userId, tenantId, firebaseUid, email: email ?? undefined, createdAt };
}

export function toIdentity(row: IdentityRow): IdentityRecord {
  return {
    account: toAccount(row),
    tenant: toTenant({ tenantId: row.tenantId, name: row.tenantName, createdAt: row.tenantCreatedAt }),
  };
}
