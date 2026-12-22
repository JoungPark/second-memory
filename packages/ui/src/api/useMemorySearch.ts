'use client';

import type { SearchMemoryResult } from '@second-memory/shared-types';
import { useCallback, useRef, useState } from 'react';
import { useMemoryApi } from './MemoryApiProvider';
import { useCreditAction } from './useCreditAction';

const SEARCH_TOP_K = 20;

export interface UseMemorySearchResult {
  query: string;
  setQuery: (query: string) => void;
  results: SearchMemoryResult[];
  loading: boolean;
  error: string | null;
  searchedQuery: string | null;
  search: () => Promise<void>;
  clear: () => void;
}

export function useMemorySearch(): UseMemorySearchResult {
  const memoryApi = useMemoryApi();
  const { clearCreditError, creditError, finishCreditAction } = useCreditAction();
  const [query, setQueryState] = useState('');
  const [results, setResults] = useState<SearchMemoryResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const requestId = useRef(0);

  const resetSearchState = useCallback(() => {
    requestId.current += 1;
    setResults([]);
    setSearchedQuery(null);
    setError(null);
    setLoading(false);
  }, []);

  const clear = useCallback(() => {
    resetSearchState();
    setQueryState('');
    clearCreditError();
  }, [clearCreditError, resetSearchState]);

  const setQuery = useCallback(
    (nextQuery: string) => {
      setQueryState(nextQuery);
      if (!nextQuery.trim()) {
        resetSearchState();
        clearCreditError();
      }
    },
    [clearCreditError, resetSearchState],
  );

  const search = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed || loading) return;

    const currentRequestId = ++requestId.current;
    setLoading(true);
    setResults([]);
    setSearchedQuery(null);
    setError(null);
    clearCreditError();

    try {
      const response = await memoryApi.searchMemories({ query: trimmed, topK: SEARCH_TOP_K });
      if (currentRequestId !== requestId.current) return;
      finishCreditAction();
      setResults(response.results);
      setSearchedQuery(trimmed);
    } catch (searchError) {
      if (currentRequestId !== requestId.current) return;
      if (!finishCreditAction(searchError)) {
        setError(searchError instanceof Error ? searchError.message : 'Failed to search memories');
      }
    } finally {
      if (currentRequestId === requestId.current) setLoading(false);
    }
  }, [clearCreditError, finishCreditAction, loading, memoryApi, query]);

  return {
    query,
    setQuery,
    results,
    loading,
    error: creditError ?? error,
    searchedQuery,
    search,
    clear,
  };
}
