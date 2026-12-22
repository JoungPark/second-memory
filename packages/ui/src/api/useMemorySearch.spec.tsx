import { InsufficientCreditsError } from '@second-memory/client-sdk';
import type { CreditsBalance, SearchMemoryResult, SearchMemoriesResponse } from '@second-memory/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemorySearch } from './useMemorySearch';

const mocks = vi.hoisted(() => ({
  memoryApi: {
    searchMemories: vi.fn(),
  },
  credits: {
    balance: null as CreditsBalance | null,
    failed: false,
    refresh: vi.fn(),
    refreshAfterAction: vi.fn(),
  },
}));

vi.mock('./MemoryApiProvider', () => ({ useMemoryApi: () => mocks.memoryApi }));
vi.mock('./CreditsProvider', () => ({ useCredits: () => mocks.credits }));

const searchResult: SearchMemoryResult = {
  id: 'memory-1',
  entryType: 'self_talk',
  content: 'A relevant reflection.',
  occurredAt: '2026-12-19T06:00:00.000Z',
  score: 0.82,
};

describe('useMemorySearch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.memoryApi.searchMemories.mockResolvedValue({ results: [searchResult] });
    mocks.credits.balance = null;
  });

  it('submits explicitly with topK 20 and exposes loading and result states', async () => {
    let resolveSearch!: (response: SearchMemoriesResponse) => void;
    mocks.memoryApi.searchMemories.mockReturnValue(
      new Promise((resolve) => {
        resolveSearch = resolve;
      }),
    );
    const { result } = renderHook(() => useMemorySearch());

    act(() => result.current.setQuery('  travel plans  '));
    expect(mocks.memoryApi.searchMemories).not.toHaveBeenCalled();

    let pendingSearch!: Promise<void>;
    act(() => {
      pendingSearch = result.current.search();
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolveSearch({ results: [searchResult] });
      await pendingSearch;
    });

    expect(mocks.memoryApi.searchMemories).toHaveBeenCalledTimes(1);
    expect(mocks.memoryApi.searchMemories).toHaveBeenCalledWith({ query: 'travel plans', topK: 20 });
    expect(result.current.loading).toBe(false);
    expect(result.current.results).toEqual([searchResult]);
    expect(result.current.searchedQuery).toBe('travel plans');
    expect(result.current.error).toBeNull();
  });

  it('ignores blank submissions without calling the API or charging', async () => {
    const { result } = renderHook(() => useMemorySearch());

    act(() => result.current.setQuery('   '));
    await act(async () => {
      await result.current.search();
    });

    expect(mocks.memoryApi.searchMemories).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.results).toEqual([]);
    expect(result.current.searchedQuery).toBeNull();
  });

  it('keeps searchedQuery for a completed zero-result search', async () => {
    mocks.memoryApi.searchMemories.mockResolvedValueOnce({ results: [] });
    const { result } = renderHook(() => useMemorySearch());

    act(() => result.current.setQuery('feeling stuck'));
    await act(async () => {
      await result.current.search();
    });

    expect(result.current.results).toEqual([]);
    expect(result.current.searchedQuery).toBe('feeling stuck');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('reports generic search failures without keeping stale results', async () => {
    mocks.memoryApi.searchMemories.mockResolvedValueOnce({ results: [searchResult] });
    mocks.memoryApi.searchMemories.mockRejectedValueOnce(new Error('Network down'));
    const { result } = renderHook(() => useMemorySearch());

    act(() => result.current.setQuery('travel'));
    await act(async () => {
      await result.current.search();
    });
    expect(result.current.results).toEqual([searchResult]);

    await act(async () => {
      await result.current.search();
    });

    await waitFor(() => expect(result.current.error).toContain('Network down'));
    expect(result.current.results).toEqual([]);
    expect(result.current.searchedQuery).toBeNull();
    expect(result.current.query).toBe('travel');
  });

  it('surfaces Note credit errors, refreshes balances, and keeps the query for retry', async () => {
    const details = {
      code: 'INSUFFICIENT_CREDITS' as const,
      creditType: 'note' as const,
      noteRemaining: 0,
      askRemaining: 2,
      resetsAt: '2099-01-01T00:00:00.000Z',
    };
    mocks.memoryApi.searchMemories.mockRejectedValueOnce(new InsufficientCreditsError(details));
    const { result } = renderHook(() => useMemorySearch());

    act(() => result.current.setQuery('travel plans'));
    await act(async () => {
      await result.current.search();
    });

    await waitFor(() => expect(result.current.error).toContain('Note credits'));
    expect(mocks.credits.refreshAfterAction).toHaveBeenCalledWith(details);
    expect(result.current.query).toBe('travel plans');
    expect(result.current.results).toEqual([]);
    expect(result.current.searchedQuery).toBeNull();
  });

  it('returns to the guidance state when cleared', async () => {
    const { result } = renderHook(() => useMemorySearch());
    act(() => result.current.setQuery('travel plans'));
    await act(async () => {
      await result.current.search();
    });
    expect(result.current.results).toEqual([searchResult]);
    expect(result.current.searchedQuery).toBe('travel plans');

    act(() => result.current.clear());

    expect(result.current.query).toBe('');
    expect(result.current.results).toEqual([]);
    expect(result.current.searchedQuery).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('resets to the guidance state when the input is deleted to empty', async () => {
    const { result } = renderHook(() => useMemorySearch());
    act(() => result.current.setQuery('travel plans'));
    await act(async () => {
      await result.current.search();
    });
    expect(result.current.searchedQuery).toBe('travel plans');

    act(() => result.current.setQuery(''));

    expect(result.current.query).toBe('');
    expect(result.current.results).toEqual([]);
    expect(result.current.searchedQuery).toBeNull();
    expect(result.current.error).toBeNull();
  });
});
