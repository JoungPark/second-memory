import type { CreditsBalance, InsufficientCreditsResponse } from '@second-memory/shared-types';

export class InsufficientCreditsError extends Error {
  constructor(readonly details: InsufficientCreditsResponse) {
    super(`No ${details.creditType === 'note' ? 'Note' : 'Ask'} credits remaining`);
    this.name = 'InsufficientCreditsError';
  }
}

function isCreditCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isCreditsBalance(value: unknown): value is CreditsBalance {
  if (typeof value !== 'object' || value === null) return false;

  const { noteRemaining, askRemaining, resetsAt } = value as Partial<CreditsBalance>;
  return (
    isCreditCount(noteRemaining) &&
    isCreditCount(askRemaining) &&
    typeof resetsAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T/.test(resetsAt) &&
    Number.isFinite(Date.parse(resetsAt))
  );
}

export function readInsufficientCredits(body: string): InsufficientCreditsError | undefined {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return;
  }

  if (
    isCreditsBalance(value) &&
    'code' in value &&
    value.code === 'INSUFFICIENT_CREDITS' &&
    'creditType' in value &&
    (value.creditType === 'note' || value.creditType === 'ask')
  ) {
    return new InsufficientCreditsError({ ...value, code: value.code, creditType: value.creditType });
  }
}
