import { Injectable } from '@nestjs/common';
import type { ResolveIdentityResponse } from '@second-memory/shared-types';
import { randomUUID } from 'node:crypto';
import { DynamoIdentityStore } from './dynamodb/dynamo-identity-store';

@Injectable()
export class UsersService {
  constructor(private readonly dynamo: DynamoIdentityStore) {}

  async findOrCreateByFirebaseUid(firebaseUid: string, email?: string): Promise<ResolveIdentityResponse> {
    const signal = AbortSignal.timeout(6_000);
    const existing = await this.dynamo.findByFirebaseUid(firebaseUid, signal);
    if (existing) return existing;

    const userId = randomUUID();
    const tenantId = randomUUID();
    const createdAt = new Date().toISOString().replace('Z', '000Z');
    return this.dynamo.createIdentity(
      {
        account: { userId, tenantId, firebaseUid, email, createdAt },
        tenant: { tenantId, createdAt },
      },
      signal,
    );
  }
}
