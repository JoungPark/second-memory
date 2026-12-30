import { Inject, Injectable } from '@nestjs/common';
import type { OAuthIntrospectionResponse } from '@second-memory/shared-types';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import { sha256Hex } from '../shared/oauth-crypto';

@Injectable()
export class OAuthIntrospectionService {
  constructor(@Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository) {}

  async introspect(token: string): Promise<OAuthIntrospectionResponse> {
    const record = await this.repository.getAccessToken(sha256Hex(token));
    if (!record || Date.parse(record.expiresAt) <= Date.now()) return { active: false };
    const grant = await this.repository.getGrant(record.userId, record.grantId);
    if (
      !grant ||
      grant.status !== 'active' ||
      grant.userId !== record.userId ||
      grant.clientId !== record.clientId ||
      grant.resource !== record.resource
    ) {
      return { active: false };
    }
    return {
      active: true,
      userId: record.userId,
      tenantId: record.tenantId,
      clientId: record.clientId,
      scopes: record.scopes,
      resource: record.resource,
      expiresAt: record.expiresAt,
    };
  }
}
