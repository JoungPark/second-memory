import { Injectable } from '@nestjs/common';
import type { IdentityRecord } from '../identity-record';
import { IdentityPrismaService } from './identity-prisma.service';
import { identityColumns, toIdentity, type IdentityRow } from './identity-query';

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: IdentityPrismaService) {}

  async findLegacyIdentity(firebaseUid: string): Promise<IdentityRecord | undefined> {
    const [row] = await this.prisma.$queryRaw<IdentityRow[]>`
      SELECT ${identityColumns}
      FROM users u JOIN tenants t ON t.id = u.tenant_id
      WHERE u.firebase_uid = ${firebaseUid}
    `;
    return row ? toIdentity(row) : undefined;
  }
}
