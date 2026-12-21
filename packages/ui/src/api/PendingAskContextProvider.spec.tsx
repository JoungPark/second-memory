import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PendingAskContextProvider, usePendingAskContext } from './PendingAskContextProvider';

function wrapper({ children }: { children: ReactNode }) {
  return <PendingAskContextProvider>{children}</PendingAskContextProvider>;
}

describe('PendingAskContextProvider', () => {
  it('sets deduplicated pending context and clears it', () => {
    const { result } = renderHook(() => usePendingAskContext(), { wrapper });

    expect(result.current.pendingContextIds).toEqual([]);

    act(() => result.current.setPendingContext(['note-1', 'related-1', 'note-1']));
    expect(result.current.pendingContextIds).toEqual(['note-1', 'related-1']);

    act(() => result.current.clearPendingContext());
    expect(result.current.pendingContextIds).toEqual([]);
  });

  it('keeps pending context until explicitly changed while screen children remount', () => {
    const { result, rerender } = renderHook(() => usePendingAskContext(), { wrapper });

    act(() => result.current.setPendingContext(['note-1']));
    rerender();
    expect(result.current.pendingContextIds).toEqual(['note-1']);
  });

  it('throws when used outside the provider', () => {
    expect(() => renderHook(() => usePendingAskContext())).toThrow(
      'usePendingAskContext must be used within a PendingAskContextProvider',
    );
  });
});
