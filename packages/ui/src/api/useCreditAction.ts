'use client';

import { InsufficientCreditsError } from '@second-memory/client-sdk';
import type { InsufficientCreditsResponse } from '@second-memory/shared-types';
import { useCallback, useState } from 'react';
import { useCredits } from './CreditsProvider';

export function formatCreditReset(resetsAt: string): string {
  return new Date(resetsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function useCreditAction() {
  const { balance, refreshAfterAction } = useCredits();
  const [rejection, setRejection] = useState<InsufficientCreditsResponse | null>(null);

  const clearCreditError = useCallback(() => setRejection(null), []);
  const finishCreditAction = useCallback(
    (error?: unknown): boolean => {
      if (error instanceof InsufficientCreditsError) {
        setRejection(error.details);
        refreshAfterAction(error.details);
        return true;
      }
      refreshAfterAction();
      return false;
    },
    [refreshAfterAction],
  );

  const remaining = rejection?.creditType === 'note' ? balance?.noteRemaining : balance?.askRemaining;
  const recovered = rejection && balance && (balance.resetsAt !== rejection.resetsAt || (remaining ?? 0) > 0);
  if (recovered) setRejection(null);

  const creditError =
    rejection && !recovered
      ? `No ${rejection.creditType === 'note' ? 'Note' : 'Ask'} credits remaining. Try again after ${formatCreditReset(rejection.resetsAt)}.`
      : null;

  return { clearCreditError, creditError, finishCreditAction };
}
