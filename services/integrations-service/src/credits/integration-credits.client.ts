import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InternalApiClient,
  InternalApiResponseError,
  REQUEST_CONTEXT_HEADERS,
  userServiceBaseUrl,
} from '@second-memory/nest-internal-api';
import type {
  ChargeCreditRequest,
  ChargeCreditResponse,
  CreditActionKind,
  RefundCreditRequest,
  RefundCreditResponse,
  RequestContext,
} from '@second-memory/shared-types';

const CREDITS_TIMEOUT_MS = 4_000;

export class InsufficientIntegrationCreditsError extends Error {
  constructor(
    readonly askRemaining: number,
    readonly resetsAt: string,
  ) {
    super('Insufficient Ask credits');
    this.name = 'InsufficientIntegrationCreditsError';
  }
}

@Injectable()
export class IntegrationCreditsClient {
  private readonly logger = new Logger(IntegrationCreditsClient.name);
  private readonly baseUrl: string;

  constructor(
    config: ConfigService,
    private readonly internalApi: InternalApiClient,
  ) {
    this.baseUrl = userServiceBaseUrl(config) + '/internal/v1/credits';
  }

  async charge(
    context: RequestContext,
    chargeId: string,
    kind: CreditActionKind = 'integration_memory',
  ): Promise<'charged' | 'already_refunded'> {
    const request: ChargeCreditRequest = { chargeId, kind };
    let response: ChargeCreditResponse | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await this.post<ChargeCreditResponse>('charge', context, request);
        break;
      } catch (error) {
        if (error instanceof InternalApiResponseError && error.status < 500) {
          throw new ServiceUnavailableException('Credits unavailable');
        }
        if (attempt === 1) throw new ServiceUnavailableException('Credits unavailable');
      }
    }
    if (!response || typeof response !== 'object') {
      throw new ServiceUnavailableException('Credits unavailable');
    }
    if (response.outcome === 'charged') return 'charged';
    if (response.outcome === 'already_refunded') return 'already_refunded';
    if (
      response.outcome === 'insufficient_credits' &&
      Number.isSafeInteger(response.askRemaining) &&
      response.askRemaining >= 0 &&
      typeof response.resetsAt === 'string' &&
      Number.isFinite(Date.parse(response.resetsAt))
    ) {
      throw new InsufficientIntegrationCreditsError(response.askRemaining, response.resetsAt);
    }
    throw new ServiceUnavailableException('Credits unavailable');
  }

  async refund(context: RequestContext, chargeId: string): Promise<void> {
    const request: RefundCreditRequest = { chargeId };
    try {
      const response = await this.post<RefundCreditResponse>('refund', context, request);
      if (response?.outcome === 'refunded' || response?.outcome === 'already_refunded') return;
    } catch {
      // Keep the original action failure. The charge ID records the retryable refund in the audit.
    }
    this.logger.warn(`Credit refund failed for charge ${chargeId}`);
  }

  private post<T>(operation: 'charge' | 'refund', context: RequestContext, request: object): Promise<T> {
    return this.internalApi.post<T>(`${this.baseUrl}/${operation}`, request, CREDITS_TIMEOUT_MS, {
      [REQUEST_CONTEXT_HEADERS.tenantId]: context.tenantId,
      [REQUEST_CONTEXT_HEADERS.userId]: context.userId,
    });
  }
}
