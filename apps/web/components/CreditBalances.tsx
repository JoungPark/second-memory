'use client';

import { formatCreditReset, useCredits } from '@second-memory/ui';

export function CreditBalances() {
  const { balance, failed, refresh } = useCredits();

  return (
    <div className="flex flex-col gap-1 text-sm text-zinc-600">
      <div aria-live="polite">
        {balance ? (
          <>
            <p className="flex flex-wrap gap-x-4">
              <span>Note credits {balance.noteRemaining}</span>
              <span>Ask credits {balance.askRemaining}</span>
              <span>
                Resets <time dateTime={balance.resetsAt}>{formatCreditReset(balance.resetsAt)}</time>
              </span>
            </p>
            {balance.askRemaining === 1 ? <p>Saving a summary also uses 1 Ask credit</p> : null}
          </>
        ) : !failed ? (
          <p>Loading credits…</p>
        ) : null}
      </div>
      {failed ? (
        <p>
          <span role="status">{balance ? 'Could not refresh credits.' : 'Credits unavailable.'}</span>{' '}
          <button type="button" onClick={refresh} className="font-medium underline">
            Retry
          </button>
        </p>
      ) : null}
    </div>
  );
}
