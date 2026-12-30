import { Inject, Injectable } from '@nestjs/common';
import type { OAuthGrantListResponse, OAuthGrantSummary } from '@second-memory/shared-types';
import { OAUTH_REPOSITORY, type GrantRecord, type OAuthRepository } from '../persistence/oauth-repository';

@Injectable()
export class OAuthGrantsService {
  constructor(@Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository) {}

  async listGrants(userId: string): Promise<OAuthGrantListResponse> {
    const grants = await this.repository.listGrants(userId);
    return {
      grants: grants
        .filter((grant) => grant.status === 'active')
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map(toGrantSummary),
    };
  }

  async revokeGrant(userId: string, grantId: string): Promise<boolean> {
    const grant = await this.repository.getGrant(userId, grantId);
    if (!grant || grant.status !== 'active') return false;
    return this.repository.revokeGrant(userId, grantId, new Date().toISOString());
  }
}

function toGrantSummary(grant: GrantRecord): OAuthGrantSummary {
  return {
    grantId: grant.grantId,
    clientId: grant.clientId,
    clientName: grant.clientName,
    scopes: grant.scopes,
    resource: grant.resource,
    createdAt: grant.createdAt,
    ...(grant.lastUsedAt === undefined ? {} : { lastUsedAt: grant.lastUsedAt }),
  };
}
