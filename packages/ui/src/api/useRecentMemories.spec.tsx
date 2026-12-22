import type { MemoryListItem } from '@second-memory/shared-types';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRecentMemories } from './useRecentMemories';

const mocks = vi.hoisted(() => ({
  memoryApi: {
    listMemories: vi.fn(),
  },
}));

vi.mock('./MemoryApiProvider', () => ({ useMemoryApi: () => mocks.memoryApi }));

function memoryItem(id: string, occurredAt: string): MemoryListItem {
  return {
    id,
    entryType: 'note',
    content: `Memory ${id}`,
    occurredAt,
    createdAt: occurredAt,
  };
}

describe('useRecentMemories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads recent memories oldest-first and paginates older pages', async () => {
    mocks.memoryApi.listMemories.mockResolvedValueOnce({
      items: [memoryItem('newest', '2026-03-02T00:00:00.000Z'), memoryItem('older', '2026-03-01T00:00:00.000Z')],
      nextCursor: 'cursor-1',
    });
    const { result } = renderHook(() => useRecentMemories(2));

    expect(result.current.loading).toBe(true);
    await act(async () => {
      await result.current.refresh();
    });

    expect(mocks.memoryApi.listMemories).toHaveBeenCalledWith({ pageSize: 2 });
    expect(result.current.items.map((item) => item.id)).toEqual(['older', 'newest']);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.loading).toBe(false);

    mocks.memoryApi.listMemories.mockResolvedValueOnce({
      items: [memoryItem('oldest', '2026-02-28T00:00:00.000Z')],
      nextCursor: undefined,
    });
    await act(async () => {
      await result.current.loadOlder();
    });

    expect(mocks.memoryApi.listMemories).toHaveBeenLastCalledWith({ pageSize: 2, cursor: 'cursor-1' });
    expect(result.current.items.map((item) => item.id)).toEqual(['oldest', 'older', 'newest']);
    expect(result.current.hasMore).toBe(false);
  });

  it('reports load failures and clears items', async () => {
    mocks.memoryApi.listMemories.mockRejectedValueOnce(new Error('Network down'));
    const { result } = renderHook(() => useRecentMemories());

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.error).toContain('Network down');
    expect(result.current.items).toEqual([]);
    expect(result.current.loading).toBe(false);
  });
});
