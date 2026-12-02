import { DynamoDBClient, GetItemCommand, type TransactWriteItem } from '@aws-sdk/client-dynamodb';
import type { ResolveIdentityResponse } from '@second-memory/shared-types';
import { IdentityConflictError, type IdentityRecord } from '../identity-record';
import { checkMatchingItem, itemAbsent } from './identity-conditions';
import {
  decodeIdentityItem,
  firebaseKey,
  identityItems,
  itemFields,
  tenantKey,
  userKey,
  type IdentityItem,
  type IdentityKey,
} from './identity-item';
import {
  isAmbiguousWrite,
  isRetryableCancellation,
  waitForContention,
  writeTransaction,
} from './identity-transactions';

export type CopyStatus = 'copied' | 'matching' | 'missing';

export class DynamoIdentityStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  private async get(Key: IdentityKey, signal?: AbortSignal) {
    const requestSignal = AbortSignal.timeout(2_000);
    const abortSignal = signal ? AbortSignal.any([requestSignal, signal]) : requestSignal;
    const { Item } = await this.client.send(new GetItemCommand({ TableName: this.table, Key, ConsistentRead: true }), {
      abortSignal,
    });
    return Item;
  }

  async findByFirebaseUid(firebaseUid: string, signal?: AbortSignal): Promise<ResolveIdentityResponse | undefined> {
    const item = await this.get(firebaseKey(firebaseUid), signal);
    if (!item) return undefined;
    const lookup = decodeIdentityItem(item);
    if (lookup.kind !== 'lookup') throw new IdentityConflictError();

    const profileItem = await this.get(userKey(lookup.value.userId), signal);
    const profile = profileItem && decodeIdentityItem(profileItem);
    if (profile?.kind !== 'user') throw new IdentityConflictError();
    return { userId: profile.value.userId, tenantId: profile.value.tenantId };
  }

  async hasUserInTenant(userId: string, tenantId: string): Promise<boolean> {
    const item = await this.get(userKey(userId));
    const profile = item && decodeIdentityItem(item);
    return profile?.kind === 'user' && profile.value.tenantId === tenantId;
  }

  async hasTenant(tenantId: string): Promise<boolean> {
    const item = await this.get(tenantKey(tenantId));
    return !!item && decodeIdentityItem(item).kind === 'tenant';
  }

  async createIdentity(record: IdentityRecord, signal?: AbortSignal): Promise<ResolveIdentityResponse> {
    const writes = identityItems(record).map((item) => this.putMissing(item));
    for (let attempt = 0; ; attempt++) {
      try {
        await writeTransaction(this.client, writes, signal);
        return { userId: record.account.userId, tenantId: record.account.tenantId };
      } catch (error) {
        const retryable = isRetryableCancellation(error) || isAmbiguousWrite(error);
        if (!retryable || signal?.aborted) throw error;
        const winner = await this.findByFirebaseUid(record.account.firebaseUid, signal);
        if (winner) return winner;
        if (attempt >= 2 || isAmbiguousWrite(error)) throw error;
        await waitForContention(attempt, signal);
      }
    }
  }

  async compareItems(items: IdentityItem[], signal?: AbortSignal): Promise<'matching' | 'missing'> {
    const actions = await this.copyActions(items, signal);
    return actions.some(({ Put }) => Put) ? 'missing' : 'matching';
  }

  async ensureItems(items: IdentityItem[], signal?: AbortSignal): Promise<CopyStatus> {
    for (let attempt = 0; ; attempt++) {
      const actions = await this.copyActions(items, signal);
      if (!actions.some(({ Put }) => Put)) return 'matching';

      try {
        await writeTransaction(this.client, actions, signal);
        return 'copied';
      } catch (error) {
        const retryable = isRetryableCancellation(error) || isAmbiguousWrite(error);
        if (!retryable || signal?.aborted) throw error;
        if (isAmbiguousWrite(error)) {
          if ((await this.compareItems(items, signal)) === 'matching') return 'matching';
          throw error;
        }
        if (attempt >= 2) throw error;
        await waitForContention(attempt, signal);
      }
    }
  }

  close(): void {
    this.client.destroy();
  }

  onModuleDestroy(): void {
    this.close();
  }

  private copyActions(items: IdentityItem[], signal?: AbortSignal): Promise<TransactWriteItem[]> {
    return Promise.all(
      items.map(async (item) => {
        const existing = await this.get({ pk: item.pk, sk: item.sk }, signal);
        if (!existing) return this.putMissing(item);
        for (const field of itemFields(item)) {
          const expected = item[field];
          if (expected ? existing[field]?.S !== expected.S : existing[field] !== undefined) {
            throw new IdentityConflictError();
          }
        }
        return checkMatchingItem(this.table, item);
      }),
    );
  }

  private putMissing(Item: IdentityItem): TransactWriteItem {
    return { Put: { TableName: this.table, Item, ...itemAbsent } };
  }
}
