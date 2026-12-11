import { HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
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
  InsufficientCreditsResponse,
  RefundCreditRequest,
  RefundCreditResponse,
  RequestContext,
} from '@second-memory/shared-types';
import { randomUUID } from 'node:crypto';

const CREDITS_TIMEOUT_MS = 4_000;

@Injectable()
export class CreditsClientService {
  private readonly logger = new Logger(CreditsClientService.name);
  private readonly baseUrl: string;

  constructor(
    config: ConfigService,
    private readonly internalApi: InternalApiClient,
  ) {
    this.baseUrl = userServiceBaseUrl(config) + '/internal/v1/credits';
  }

  async charge(context: RequestContext, kind: CreditActionKind, previousChargeId?: string): Promise<string> {
    const request: ChargeCreditRequest = { chargeId: previousChargeId ?? randomUUID(), kind };
    let response: ChargeCreditResponse | null;
    try {
      response = await this.post<ChargeCreditResponse | null>('charge', context, request);
    } catch (error) {
      // The charge might have committed even though no paid work started.
      if (!previousChargeId && (!(error instanceof InternalApiResponseError) || error.status >= 500)) {
        await this.refund(context, request.chargeId);
      }
      throw new ServiceUnavailableException('Credits unavailable');
    }
    if (response?.outcome === 'charged') return request.chargeId;
    if (response?.outcome === 'already_refunded' && previousChargeId) return this.charge(context, kind);
    if (
      response?.outcome === 'insufficient_credits' &&
      Number.isSafeInteger(response.noteRemaining) &&
      response.noteRemaining >= 0 &&
      Number.isSafeInteger(response.askRemaining) &&
      response.askRemaining >= 0 &&
      typeof response.resetsAt === 'string' &&
      Number.isFinite(Date.parse(response.resetsAt))
    ) {
      const error: InsufficientCreditsResponse = {
        code: 'INSUFFICIENT_CREDITS',
        creditType: kind === 'capture' ? 'note' : 'ask',
        noteRemaining: response.noteRemaining,
        askRemaining: response.askRemaining,
        resetsAt: response.resetsAt,
      };
      throw new HttpException(error, HttpStatus.TOO_MANY_REQUESTS);
    }
    throw new ServiceUnavailableException('Credits unavailable');
  }

  async refund(context: RequestContext, chargeId: string): Promise<void> {
    const request: RefundCreditRequest = { chargeId };
    try {
      const response = await this.post<RefundCreditResponse | null>('refund', context, request);
      if (response?.outcome === 'refunded' || response?.outcome === 'already_refunded') return;
    } catch {
      // Preserve the original action error. The charge ID identifies the failed refund in the audit.
    }
    this.logger.warn(`Credit refund failed for charge ${chargeId}`);
  }

  private async post<T>(operation: 'charge' | 'refund', context: RequestContext, request: object): Promise<T> {
    const send = () =>
      this.internalApi.post<T>(`${this.baseUrl}/${operation}`, request, CREDITS_TIMEOUT_MS, {
        [REQUEST_CONTEXT_HEADERS.tenantId]: context.tenantId,
        [REQUEST_CONTEXT_HEADERS.userId]: context.userId,
      });
    try {
      return await send();
    } catch (error) {
      if (error instanceof InternalApiResponseError && error.status < 500 && error.status !== 429) throw error;
      return send();
    }
  }
}
