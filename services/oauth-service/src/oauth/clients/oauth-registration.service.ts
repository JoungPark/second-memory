import { Inject, Injectable } from '@nestjs/common';
import { OAUTH_REPOSITORY, type DcrClientRecord, type OAuthRepository } from '../persistence/oauth-repository';
import { DCR_LIMIT_PER_WINDOW, DCR_WINDOW_SECONDS } from '../shared/oauth.constants';
import { randomToken, sha256Hex } from '../shared/oauth-crypto';
import { OAuthProblem } from '../shared/oauth-errors';
import { parseDcrMetadata } from './client-metadata';

@Injectable()
export class OAuthRegistrationService {
  constructor(@Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository) {}

  async registerClient(body: unknown, ip: string | undefined): Promise<DcrClientRecord> {
    const ipHash = sha256Hex(`dcr:${ip || 'unknown'}`);
    const allowed = await this.repository.consumeDcrQuota(ipHash, Date.now(), DCR_LIMIT_PER_WINDOW, DCR_WINDOW_SECONDS);
    if (!allowed) {
      throw new OAuthProblem('too_many_requests', 'Too many client registration requests', 429, {
        'Retry-After': String(DCR_WINDOW_SECONDS),
      });
    }
    const metadata = parseDcrMetadata(body);
    const record: DcrClientRecord = {
      ...metadata,
      clientId: `oauth_${randomToken(18)}`,
      source: 'dcr',
      createdAt: new Date().toISOString(),
    };
    await this.repository.putDcrClient(record);
    return record;
  }
}
