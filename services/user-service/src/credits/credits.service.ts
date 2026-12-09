import { ForbiddenException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ChargeCreditRequest,
  ChargeCreditResponse,
  CreditsBalance,
  RefundCreditRequest,
  RefundCreditResponse,
  RequestContext,
} from '@second-memory/shared-types';
import { isRetryableCancellation, waitForContention } from '../database/dynamo-transactions';
import { creditField, type CreditCounts } from './credit-items';
import { DynamoCreditsStore } from './dynamo-credits-store';

const DAY_MS = 86_400_000;
const MAX_WRITE_ATTEMPTS = 5;

function limit(config: ConfigService, name: string, fallback: number): number {
  const value = config.get<string>(name)?.trim();
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return Number(value);
}

function utcDay(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

@Injectable()
export class CreditsService {
  private readonly logger = new Logger(CreditsService.name);
  private readonly defaults: CreditCounts;

  constructor(
    private readonly store: DynamoCreditsStore,
    config: ConfigService,
  ) {
    this.defaults = {
      noteRemaining: limit(config, 'NOTE_DAILY_CREDIT_LIMIT', 10),
      askRemaining: limit(config, 'ASK_DAILY_CREDIT_LIMIT', 6),
    };
  }

  balance(account: RequestContext): Promise<CreditsBalance> {
    return this.run('read', () => this.readBalance(account, Date.now()));
  }

  charge(account: RequestContext, request: ChargeCreditRequest): Promise<ChargeCreditResponse> {
    return this.run('charge', async () => {
      await this.checkOwner(account);
      return this.retryOnContention(async () => {
        const previous = await this.store.readCharge(account, request.chargeId);
        const now = Date.now();
        if (previous) {
          if (previous.kind !== request.kind) return { outcome: 'charge_conflict' };
          if (previous.netCredits === 0) return { outcome: 'already_refunded' };
          return { outcome: 'charged', ...(await this.readBalance(account, now)) };
        }

        const creditDay = utcDay(now);
        const balance = await this.store.readBalance(account, creditDay);
        if ((balance ?? this.defaults)[creditField(request.kind)] === 0) {
          return { outcome: 'insufficient_credits', ...this.withReset(balance ?? this.defaults, now) };
        }

        await this.store.debit(
          account,
          request,
          creditDay,
          new Date(now).toISOString(),
          this.defaults,
          balance !== undefined,
        );
        return { outcome: 'charged', ...(await this.readBalance(account, Date.now())) };
      });
    });
  }

  refund(account: RequestContext, request: RefundCreditRequest): Promise<RefundCreditResponse> {
    return this.run('refund', async () => {
      await this.checkOwner(account);
      return this.retryOnContention(async () => {
        const charge = await this.store.readCharge(account, request.chargeId);
        if (!charge) return { outcome: 'not_found' };
        if (charge.netCredits === 0) return { outcome: 'already_refunded' };
        await this.store.refund(account, request.chargeId, charge, new Date(Date.now()).toISOString());
        return { outcome: 'refunded' };
      });
    });
  }

  private async checkOwner(account: RequestContext): Promise<void> {
    if (!(await this.store.ownsAccount(account))) throw new ForbiddenException('Invalid account context');
  }

  private async readBalance(account: RequestContext, now: number): Promise<CreditsBalance> {
    const counts = await this.store.readBalance(account, utcDay(now));
    return this.withReset(counts ?? this.defaults, now);
  }

  private withReset(counts: CreditCounts, now: number): CreditsBalance {
    return { ...counts, resetsAt: new Date((Math.floor(now / DAY_MS) + 1) * DAY_MS).toISOString() };
  }

  private async retryOnContention<T>(operation: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await operation();
      } catch (error) {
        if (attempt >= MAX_WRITE_ATTEMPTS || !isRetryableCancellation(error)) throw error;
        await waitForContention(attempt - 1);
      }
    }
  }

  private async run<T>(operation: string, execute: () => Promise<T>): Promise<T> {
    try {
      return await execute();
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      this.logger.warn(`Credit ${operation} failed (${error instanceof Error ? error.name : 'unknown'})`);
      throw new ServiceUnavailableException('Credits unavailable');
    }
  }
}
