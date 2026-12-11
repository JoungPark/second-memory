'use client';

import { UserApiClient } from '@second-memory/client-sdk';
import type { CreditsBalance } from '@second-memory/shared-types';
import type { User } from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type CreditsState = {
  balance: CreditsBalance | null;
  failed: boolean;
};

type CreditsContextValue = CreditsState & {
  refresh: () => void;
  refreshAfterAction: (balance?: CreditsBalance) => void;
};

type CreditsProviderProps = {
  baseUrl: string;
  user: User;
  subscribeToFocus: (refresh: () => void) => () => void;
  children: ReactNode;
};

const CreditsContext = createContext<CreditsContextValue | null>(null);

function isCurrent(balance: CreditsBalance): boolean {
  return Date.parse(balance.resetsAt) > Date.now();
}

export function CreditsProvider({ baseUrl, user, subscribeToFocus, children }: CreditsProviderProps) {
  const client = useMemo(() => new UserApiClient({ baseUrl, getIdToken: () => user.getIdToken() }), [baseUrl, user]);
  const [state, setState] = useState<CreditsState>({ balance: null, failed: false });
  const active = useRef(false);
  const pending = useRef<AbortController | null>(null);

  const load = useCallback(
    async (replace = false) => {
      if (!active.current || (pending.current && !replace)) return;

      pending.current?.abort();
      const request = new AbortController();
      pending.current = request;
      setState((current) => {
        if (current.balance && !isCurrent(current.balance)) return { balance: null, failed: false };
        return current.failed ? { ...current, failed: false } : current;
      });

      try {
        const balance = await client.getCredits(request.signal);
        if (pending.current !== request) return;
        setState(isCurrent(balance) ? { balance, failed: false } : { balance: null, failed: true });
      } catch {
        if (pending.current !== request) return;
        setState(({ balance }) => ({
          balance: balance && isCurrent(balance) ? balance : null,
          failed: true,
        }));
      } finally {
        if (pending.current === request) pending.current = null;
      }
    },
    [client],
  );

  const refresh = useCallback(() => void load(), [load]);

  const refreshAfterAction = useCallback(
    (balance?: CreditsBalance) => {
      if (!active.current) return;
      if (balance && isCurrent(balance)) setState({ balance, failed: false });
      // Start a fresh read after the action, even if a focus read was already in flight.
      void load(true);
    },
    [load],
  );

  useEffect(() => {
    active.current = true;
    refresh();
    const unsubscribe = subscribeToFocus(refresh);
    return () => {
      active.current = false;
      pending.current?.abort();
      pending.current = null;
      unsubscribe();
    };
  }, [refresh, subscribeToFocus]);

  const resetsAt = state.balance?.resetsAt;
  useEffect(() => {
    if (!resetsAt) return;

    const timer = setTimeout(
      () => {
        void load(true);
      },
      Math.max(0, Date.parse(resetsAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [load, resetsAt]);

  const value = useMemo(() => ({ ...state, refresh, refreshAfterAction }), [state, refresh, refreshAfterAction]);

  return <CreditsContext.Provider value={value}>{children}</CreditsContext.Provider>;
}

export function useCredits(): CreditsContextValue {
  const context = useContext(CreditsContext);
  if (!context) throw new Error('useCredits must be used within a CreditsProvider');
  return context;
}
