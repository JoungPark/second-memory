import { InsufficientCreditsError } from '@second-memory/client-sdk';
import type { CreditsBalance, SearchMemoryResult } from '@second-memory/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNoteCapture } from './useNoteCapture';

const mocks = vi.hoisted(() => ({
  memoryApi: {
    createMemory: vi.fn(),
    listMemories: vi.fn(),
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

const relatedMemory: SearchMemoryResult = {
  id: 'related-1',
  entryType: 'note',
  content: 'A related memory.',
  occurredAt: '2026-01-15T00:00:00.000Z',
  score: 0.8,
};

describe('useNoteCapture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.memoryApi.listMemories.mockResolvedValue({ items: [] });
    mocks.memoryApi.createMemory.mockResolvedValue({
      id: 'note-1',
      createdAt: '2026-03-01T10:00:00.000Z',
      relatedMemories: [relatedMemory],
    });
    mocks.credits.balance = null;
  });

  it('sends includeContext and returns the captured note with related memories', async () => {
    const { result } = renderHook(() => useNoteCapture());

    act(() => result.current.setText('  Fresh reflection  '));
    let captured = null;
    await act(async () => {
      captured = await result.current.sendNote();
    });

    expect(mocks.memoryApi.createMemory).toHaveBeenCalledWith({
      entryType: 'self_talk',
      content: 'Fresh reflection',
      includeContext: true,
    });
    expect(captured).toEqual({
      id: 'note-1',
      createdAt: '2026-03-01T10:00:00.000Z',
      content: 'Fresh reflection',
      entryType: 'self_talk',
      relatedMemories: [relatedMemory],
    });
    expect(result.current.text).toBe('');
    expect(result.current.error).toBeNull();
    expect(mocks.memoryApi.listMemories).not.toHaveBeenCalled();
  });

  it('defaults related memories to an empty array when omitted', async () => {
    mocks.memoryApi.createMemory.mockResolvedValueOnce({
      id: 'note-1',
      createdAt: '2026-03-01T10:00:00.000Z',
    });
    const { result } = renderHook(() => useNoteCapture());

    act(() => result.current.setText('No context'));
    let captured = null;
    await act(async () => {
      captured = await result.current.sendNote();
    });

    expect(captured).toMatchObject({ id: 'note-1', relatedMemories: [] });
  });

  it('returns null and reports credit errors when capture is rejected', async () => {
    mocks.memoryApi.createMemory.mockRejectedValueOnce(
      new InsufficientCreditsError({
        code: 'INSUFFICIENT_CREDITS',
        creditType: 'note',
        noteRemaining: 0,
        askRemaining: 2,
        resetsAt: '2099-01-01T00:00:00.000Z',
      }),
    );
    const { result } = renderHook(() => useNoteCapture());

    act(() => result.current.setText('Reflection'));
    let captured = null;
    await act(async () => {
      captured = await result.current.sendNote();
    });

    await waitFor(() => expect(result.current.error).toContain('Note credits'));
    expect(captured).toBeNull();
    expect(result.current.text).toBe('Reflection');
  });
});
