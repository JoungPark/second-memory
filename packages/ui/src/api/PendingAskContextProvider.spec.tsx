import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PendingAskContextProvider, usePendingAskContext, type PendingAskMemory } from './PendingAskContextProvider';

function wrapper({ children }: { children: ReactNode }) {
  return <PendingAskContextProvider>{children}</PendingAskContextProvider>;
}

const savedNote: PendingAskMemory = {
  id: 'note-1',
  entryType: 'self_talk',
  content: 'A new reflection.',
  occurredAt: '2026-03-01T10:00:00.000Z',
  kind: 'new_message',
};

const relatedMemory: PendingAskMemory = {
  id: 'related-1',
  entryType: 'note',
  content: 'A related memory.',
  occurredAt: '2026-01-15T00:00:00.000Z',
  kind: 'memory',
};

describe('PendingAskContextProvider', () => {
  it('sets deduplicated pending context memories and derived ids, and clears them', () => {
    const { result } = renderHook(() => usePendingAskContext(), { wrapper });

    expect(result.current.pendingContext).toEqual([]);
    expect(result.current.pendingContextIds).toEqual([]);

    act(() => result.current.setPendingContext([savedNote, relatedMemory, { ...savedNote }]));
    expect(result.current.pendingContext).toEqual([savedNote, relatedMemory]);
    expect(result.current.pendingContextIds).toEqual(['note-1', 'related-1']);

    act(() => result.current.clearPendingContext());
    expect(result.current.pendingContext).toEqual([]);
    expect(result.current.pendingContextIds).toEqual([]);
  });

  it('keeps pending context until explicitly changed while screen children remount', () => {
    const { result, rerender } = renderHook(() => usePendingAskContext(), { wrapper });

    act(() => result.current.setPendingContext([savedNote]));
    rerender();
    expect(result.current.pendingContext).toEqual([savedNote]);
  });

  it('throws when used outside the provider', () => {
    expect(() => renderHook(() => usePendingAskContext())).toThrow(
      'usePendingAskContext must be used within a PendingAskContextProvider',
    );
  });
});
