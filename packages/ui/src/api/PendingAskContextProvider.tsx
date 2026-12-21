'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type PendingAskContextValue = {
  pendingContextIds: string[];
  setPendingContext: (memoryIds: string[]) => void;
  clearPendingContext: () => void;
};

const PendingAskContext = createContext<PendingAskContextValue | null>(null);

export function PendingAskContextProvider({ children }: { children: ReactNode }) {
  const [pendingContextIds, setPendingContextIds] = useState<string[]>([]);

  const setPendingContext = useCallback((memoryIds: string[]) => {
    setPendingContextIds([...new Set(memoryIds)]);
  }, []);

  const clearPendingContext = useCallback(() => {
    setPendingContextIds([]);
  }, []);

  const value = useMemo(
    () => ({ pendingContextIds, setPendingContext, clearPendingContext }),
    [pendingContextIds, setPendingContext, clearPendingContext],
  );

  return <PendingAskContext.Provider value={value}>{children}</PendingAskContext.Provider>;
}

export function usePendingAskContext(): PendingAskContextValue {
  const context = useContext(PendingAskContext);

  if (!context) {
    throw new Error('usePendingAskContext must be used within a PendingAskContextProvider');
  }

  return context;
}
