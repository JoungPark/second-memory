import { InsufficientCreditsError } from '@second-memory/client-sdk';
import type { AskMessageResponse, CreditsBalance } from '@second-memory/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAskChat } from './useAskChat';

const mocks = vi.hoisted(() => ({
  askApi: {
    sendMessage: vi.fn(),
    endSession: vi.fn(),
    closeSession: vi.fn(),
  },
  credits: {
    balance: null as CreditsBalance | null,
    failed: false,
    refresh: vi.fn(),
    refreshAfterAction: vi.fn(),
  },
}));

vi.mock('./AskApiProvider', () => ({ useAskApi: () => mocks.askApi }));
vi.mock('./CreditsProvider', () => ({ useCredits: () => mocks.credits }));

function askResponse(overrides: Partial<AskMessageResponse> = {}): AskMessageResponse {
  return {
    sessionId: 'session-1',
    answer: 'An answer.',
    citations: [],
    confidence: 1,
    lowConfidenceFlag: false,
    ...overrides,
  };
}

describe('useAskChat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.askApi.sendMessage.mockResolvedValue(askResponse());
    mocks.credits.balance = null;
  });

  it('forwards deduplicated memoryIds and returns sent on success', async () => {
    const { result } = renderHook(() => useAskChat());

    let sendResult;
    await act(async () => {
      sendResult = await result.current.sendMessage('What did I mean?', {
        memoryIds: ['note-1', 'related-1', 'note-1'],
      });
    });

    expect(mocks.askApi.sendMessage).toHaveBeenCalledWith({
      sessionId: undefined,
      message: 'What did I mean?',
      memoryIds: ['note-1', 'related-1'],
    });
    expect(sendResult).toBe('sent');
    expect(result.current.hasConversation).toBe(true);
  });

  it('omits memoryIds when none are provided or the list is empty', async () => {
    const { result } = renderHook(() => useAskChat());

    await act(async () => {
      await result.current.sendMessage('First question');
    });
    expect(mocks.askApi.sendMessage).toHaveBeenLastCalledWith({
      sessionId: undefined,
      message: 'First question',
    });

    await act(async () => {
      await result.current.sendMessage('Second question', { memoryIds: [] });
    });
    expect(mocks.askApi.sendMessage).toHaveBeenLastCalledWith({
      sessionId: 'session-1',
      message: 'Second question',
    });
  });

  it('returns insufficient_credits and removes the optimistic message when Ask credits are exhausted', async () => {
    mocks.askApi.sendMessage.mockRejectedValueOnce(
      new InsufficientCreditsError({
        code: 'INSUFFICIENT_CREDITS',
        creditType: 'ask',
        noteRemaining: 2,
        askRemaining: 0,
        resetsAt: '2099-01-01T00:00:00.000Z',
      }),
    );
    const { result } = renderHook(() => useAskChat());

    let sendResult;
    await act(async () => {
      sendResult = await result.current.sendMessage('Question', { memoryIds: ['note-1'] });
    });

    expect(sendResult).toBe('insufficient_credits');
    expect(result.current.messages).toEqual([]);
    await waitFor(() => expect(result.current.error).toContain('Ask credits'));
  });

  it('returns error and keeps the error message on generic failure', async () => {
    mocks.askApi.sendMessage.mockRejectedValueOnce(new Error('Network down'));
    const { result } = renderHook(() => useAskChat());

    let sendResult;
    await act(async () => {
      sendResult = await result.current.sendMessage('Question');
    });

    expect(sendResult).toBe('error');
    await waitFor(() => expect(result.current.error).toContain('Network down'));
  });
});
