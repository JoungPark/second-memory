import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';
import type { ResolveIdentityResponse } from '@second-memory/shared-types';
import { IdentityConflictError, type IdentityRecord } from '../identity-record';
import { decodeIdentityItem, firebaseKey, identityItems, userKey, type IdentityKey } from './identity-item';
import {
  isAmbiguousWrite,
  isRetryableCancellation,
  waitForContention,
  writeTransaction,
} from '../../database/dynamo-transactions';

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

  async createIdentity(record: IdentityRecord, signal?: AbortSignal): Promise<ResolveIdentityResponse> {
    const writes = identityItems(record).map((Item) => ({
      Put: { TableName: this.table, Item, ConditionExpression: 'attribute_not_exists(pk)' },
    }));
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

  onModuleDestroy(): void {
    this.client.destroy();
  }
}
