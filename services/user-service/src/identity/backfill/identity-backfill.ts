import { DynamoIdentityStore, type CopyStatus } from '../dynamodb/dynamo-identity-store';
import { identityItems, tenantItem } from '../dynamodb/identity-item';
import { IdentityConflictError } from '../identity-record';
import { PostgresIdentityCopy } from './postgres-copy';

export type CopyMode = 'dry-run' | 'apply' | 'verify';

function counts() {
  return { copied: 0, matching: 0, missing: 0, conflicts: 0 };
}

export class IdentityBackfill {
  readonly counts = { tenants: counts(), identities: counts(), entryOwners: counts(), tagTenants: counts() };

  constructor(
    private readonly postgres: PostgresIdentityCopy,
    private readonly dynamo: DynamoIdentityStore,
  ) {}

  async run(mode: CopyMode): Promise<boolean> {
    const copy = (items: ReturnType<typeof identityItems>) =>
      mode === 'apply' ? this.dynamo.ensureItems(items) : this.dynamo.compareItems(items);
    for await (const tenant of this.postgres.tenants()) {
      await this.count(mode, 'tenants', () => copy([tenantItem(tenant)]));
    }
    for await (const identity of this.postgres.identities()) {
      await this.count(mode, 'identities', () => copy(identityItems(identity)));
    }
    if (mode === 'verify') await this.verifyOwners();
    return Object.values(this.counts).every(
      ({ missing, conflicts }) => conflicts === 0 && (mode === 'dry-run' || missing === 0),
    );
  }

  private async verifyOwners() {
    const tenants = new Map<string, boolean>();
    for (const { userId, tenantId } of await this.postgres.readOwnerReferences()) {
      let hasTenant = tenants.get(tenantId);
      if (hasTenant === undefined) {
        hasTenant = await this.dynamo.hasTenant(tenantId);
        tenants.set(tenantId, hasTenant);
      }
      if (userId === null) {
        this.counts.tagTenants[hasTenant ? 'matching' : 'missing']++;
      } else {
        const found = hasTenant && (await this.dynamo.hasUserInTenant(userId, tenantId));
        this.counts.entryOwners[found ? 'matching' : 'missing']++;
      }
    }
  }

  private async count(mode: CopyMode, group: keyof IdentityBackfill['counts'], check: () => Promise<CopyStatus>) {
    try {
      this.counts[group][await check()]++;
    } catch (error) {
      if (!(error instanceof IdentityConflictError)) throw error;
      this.counts[group].conflicts++;
      if (mode === 'apply') throw error;
    }
  }
}
