'use client';

import { useMemorySearch, type UseMemorySearchResult } from '@second-memory/ui';
import { createContext, useContext, type ReactNode } from 'react';

const MemorySearchContext = createContext<UseMemorySearchResult | null>(null);

export function MemorySearchProvider({ children }: { children: ReactNode }) {
  const search = useMemorySearch();

  return <MemorySearchContext.Provider value={search}>{children}</MemorySearchContext.Provider>;
}

export function useMemorySearchState(): UseMemorySearchResult {
  const context = useContext(MemorySearchContext);
  if (!context) {
    throw new Error('useMemorySearchState must be used within a MemorySearchProvider');
  }

  return context;
}
