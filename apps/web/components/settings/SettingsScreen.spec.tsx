import type { OAuthGrantSummary } from '@second-memory/client-sdk';
import { cleanup, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  user: { displayName: 'Alice', email: 'alice@example.com' },
  grants: [] as OAuthGrantSummary[],
}));

vi.mock('next/link', async () => {
  const React = await import('react');
  type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode };
  return {
    default: React.forwardRef<HTMLAnchorElement, LinkProps>(function Link({ href, children, onClick, ...props }, ref) {
      return React.createElement(
        'a',
        {
          ...props,
          href,
          ref,
          onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            onClick?.(event);
            event.preventDefault();
          },
        },
        children,
      );
    }),
  };
});
vi.mock('@second-memory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@second-memory/ui')>();
  return {
    ...actual,
    useAuth: () => ({ user: mocks.user, loading: false }),
    useCredits: () => ({
      balance: {
        noteRemaining: 3,
        askRemaining: 2,
        resetsAt: '2026-12-31T00:00:00.000Z',
      },
      failed: false,
      refresh: vi.fn(),
    }),
    useOAuthGrants: () => ({
      grants: mocks.grants,
      loading: false,
      error: null,
      revokingId: null,
      refresh: vi.fn(),
      revokeGrant: vi.fn(),
    }),
  };
});

import { SettingsScreen } from './SettingsScreen';

const grant: OAuthGrantSummary = {
  grantId: '00000000-0000-4000-8000-000000000043',
  clientId: 'https://claude.example.test/client.json',
  clientName: 'Claude',
  scopes: ['memories:read'],
  resource: 'https://mcp.example.test',
  createdAt: '2026-12-30T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.grants = [grant];
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('SettingsScreen', () => {
  it('keeps account and credits behavior and adds Connected apps', () => {
    render(<SettingsScreen />);

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('alice@example.com')).toBeTruthy();
    expect(screen.getByText('Note credits 3')).toBeTruthy();
    expect(screen.getByText('Ask credits 2')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Connected apps' })).toBeTruthy();
    expect(screen.getByText('Claude')).toBeTruthy();
  });

  it('renders nothing while signed out and shows the sign-in gate behavior unchanged', () => {
    mocks.user = undefined as unknown as typeof mocks.user;
    const { container } = render(<SettingsScreen />);

    expect(container.textContent).toBe('');
  });
});
