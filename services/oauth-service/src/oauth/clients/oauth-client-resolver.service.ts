import { Inject, Injectable } from '@nestjs/common';
import { OAUTH_REPOSITORY, type OAuthRepository } from '../persistence/oauth-repository';
import type { OAuthClient, OAuthClientResolver } from '../shared/oauth-client';
import { CIMD_LOADER, type CimdLoader } from './cimd-loader';
import { isCimdClientId, parseCimdMetadata } from './client-metadata';

@Injectable()
export class OAuthClientResolverService implements OAuthClientResolver {
  constructor(
    @Inject(OAUTH_REPOSITORY) private readonly repository: OAuthRepository,
    @Inject(CIMD_LOADER) private readonly cimdLoader: CimdLoader,
  ) {}

  async resolveClient(clientId: string): Promise<OAuthClient | undefined> {
    if (isCimdClientId(clientId)) {
      try {
        const metadata = await this.cimdLoader.load(clientId);
        return parseCimdMetadata(clientId, metadata);
      } catch {
        return undefined;
      }
    }
    const client = await this.repository.getDcrClient(clientId);
    return client ? { ...client } : undefined;
  }
}
