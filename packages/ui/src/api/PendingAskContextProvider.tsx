'use client';

import type { EntryType } from '@second-memory/shared-types';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export interface PendingAskMemory {
  id: string;
  entryType: EntryType;
  content: string;
  occurredAt: string;
  kind: 'memory' | 'new_message';
}

type PendingAskContextValue = {
  pendingContext: PendingAskMemory[];
  pendingContextIds: string[];
  setPendingContext: (memories: PendingAskMemory[]) => void;
  clearPendingContext: () => void;
};

const PendingAskContext = createContext<PendingAskContextValue | null>(null);

function dedupeMemories(memories: PendingAskMemory[]): PendingAskMemory[] {
  const seen = new Set<string>();
  const unique: PendingAskMemory[] = [];

  for (const memory of memories) {
    if (seen.has(memory.id)) {
      continue;
    }
    seen.add(memory.id);
    unique.push(memory);
  }

  return unique;
}

export function PendingAskContextProvider({ children }: { children: ReactNode }) {
  const [pendingContext, setPendingContextState] = useState<PendingAskMemory[]>([]);

  const setPendingContext = useCallback((memories: PendingAskMemory[]) => {
    setPendingContextState(dedupeMemories(memories));
  }, []);

  const clearPendingContext = useCallback(() => {
    setPendingContextState([]);
  }, []);

  const value = useMemo(
    () => ({
      pendingContext,
      pendingContextIds: pendingContext.map((memory) => memory.id),
      setPendingContext,
      clearPendingContext,
    }),
    [clearPendingContext, pendingContext, setPendingContext],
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
