import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  search: {} as Record<string, unknown>,
  recent: {} as Record<string, unknown>,
  askChat: {} as Record<string, unknown>,
  pending: {} as Record<string, unknown>,
}));

vi.mock('@/components/providers/MemorySearchProvider', () => ({
  useMemorySearchState: () => mocks.search,
}));
vi.mock('@/components/providers/AskChatProvider', () => ({
  useAskChatState: () => mocks.askChat,
}));
vi.mock('@second-memory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@second-memory/ui')>();
  return {
    ...actual,
    useRecentMemories: () => mocks.recent,
    usePendingAskContext: () => mocks.pending,
  };
});

import { AskScreen } from './AskScreen';
import { RecentScreen } from './RecentScreen';
import { SearchScreen } from './SearchScreen';

const occurredAt = '2026-12-29T09:00:00.000Z';
const content = 'Project review\nWhen: Tuesday, 29 December 2026, 10:00–11:00 (Europe/Berlin)';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  mocks.search = {
    query: 'project review',
    setQuery: vi.fn(),
    results: [{ id: 'memory-1', entryType: 'calendar_event', content, occurredAt, score: 0.87 }],
    loading: false,
    error: null,
    searchedQuery: 'project review',
    search: vi.fn(),
    clear: vi.fn(),
  };
  mocks.recent = {
    items: [{ id: 'memory-1', entryType: 'calendar_event', content, occurredAt, createdAt: occurredAt }],
    loading: false,
    loadingMore: false,
    error: null,
    hasMore: false,
    refresh: vi.fn(),
    loadOlder: vi.fn(),
  };
  mocks.askChat = {
    messages: [
      {
        id: 'answer-1',
        role: 'assistant',
        content: 'You had a project review in the morning.',
        citations: [
          {
            memoryId: 'memory-1',
            entryType: 'calendar_event',
            excerpt: 'Project review — Tuesday, 29 December',
          },
        ],
      },
    ],
    sendMessage: vi.fn(),
    saveSession: vi.fn(),
    closeSession: vi.fn(),
    submitting: false,
    saving: false,
    error: null,
    hasConversation: true,
    phase: 'chat',
    summaryText: null,
    text: '',
    setText: vi.fn(),
  };
  mocks.pending = {
    pendingContext: [{ id: 'memory-1', kind: 'memory', entryType: 'calendar_event', content, occurredAt }],
    pendingContextIds: ['memory-1'],
    setPendingContext: vi.fn(),
    clearPendingContext: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('Calendar event memories in signed-in views', () => {
  it('renders a search result with the Calendar event label and multi-line content', () => {
    const { container } = render(<SearchScreen />);

    expect(screen.getByText('Calendar event')).toBeTruthy();
    expect(screen.getByText('Score 0.87')).toBeTruthy();
    expect(container.textContent).toContain('Project review');
    expect(container.textContent).toContain('When: Tuesday, 29 December 2026, 10:00–11:00 (Europe/Berlin)');
  });

  it('renders a recent calendar memory with its label', () => {
    const { container } = render(<RecentScreen />);

    expect(screen.getByText('Calendar event')).toBeTruthy();
    expect(container.textContent).toContain('Project review');
    expect(container.textContent).toContain('When: Tuesday, 29 December 2026, 10:00–11:00 (Europe/Berlin)');
  });

  it('renders calendar memories as attached Ask context and citations', () => {
    const { container } = render(<AskScreen />);

    expect(screen.getAllByText('Calendar event')).toHaveLength(2);
    expect(container.textContent).toContain('Attached memories');
    expect(container.textContent).toContain('You had a project review in the morning.');
    expect(container.textContent).toContain('Project review — Tuesday, 29 December');
  });
});
