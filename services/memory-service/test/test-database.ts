import { UnauthorizedException } from '@nestjs/common';
import type { ResolveIdentityRequest, ResolveIdentityResponse } from '@second-memory/shared-types';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '../prisma/generated';

export const prisma = new PrismaClient();
const accounts = new Map<string, ResolveIdentityResponse>();

export function createTestAccount(firebaseUid: string, tenantId: string = randomUUID()): ResolveIdentityResponse {
  const account = { userId: randomUUID(), tenantId };
  accounts.set(firebaseUid, account);
  return account;
}

export const testIdentityClient = {
  async resolveIdentity({ idToken }: ResolveIdentityRequest) {
    const account = accounts.get(idToken);
    if (!account) {
      throw new UnauthorizedException('Unknown test account');
    }
    return account;
  },
};

export async function resetDatabase(): Promise<void> {
  accounts.clear();
  await prisma.entryTag.deleteMany();
  await prisma.entryEmbedding.deleteMany();
  await prisma.outboxEvent.deleteMany();
  await prisma.entry.deleteMany();
  await prisma.tag.deleteMany();
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
