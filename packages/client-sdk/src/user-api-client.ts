import type { CreditsBalance } from '@second-memory/shared-types';
import { isCreditsBalance } from './credits-response.js';
import { authenticatedRequest } from './request.js';
import type { GetIdToken } from './types.js';

export interface UserApiClientOptions {
  baseUrl: string;
  getIdToken: GetIdToken;
}

export class UserApiClient {
  private readonly baseUrl: string;
  private readonly getIdToken: GetIdToken;

  constructor(options: UserApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getIdToken = options.getIdToken;
  }

  async getCredits(signal?: AbortSignal): Promise<CreditsBalance> {
    const response = await authenticatedRequest(
      this.baseUrl,
      this.getIdToken,
      '/v1/credits',
      { method: 'GET', signal },
      'User API',
    );
    const balance: unknown = await response.json();
    if (!isCreditsBalance(balance)) throw new Error('User API returned an invalid credit balance');
    return balance;
  }
}
