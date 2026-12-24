import { fireEvent, render, screen } from '@testing-library/react';
import type { User } from 'firebase/auth';
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pathname: '/',
  user: { displayName: 'Alice', email: 'alice@example.com' } as User,
  signOutUser: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname, useRouter: () => ({ push: vi.fn() }) }));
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
    useAuth: () => ({ user: mocks.user, signOutUser: mocks.signOutUser }),
    useAskChat: () => ({
      messages: [],
      sendMessage: vi.fn(),
      saveSession: vi.fn(),
      closeSession: vi.fn(),
      submitting: false,
      saving: false,
      error: null,
      hasConversation: false,
      phase: 'chat',
      summaryText: null,
    }),
    useMemorySearch: () => ({
      query: '',
      setQuery: vi.fn(),
      results: [],
      loading: false,
      error: null,
      searchedQuery: null,
      search: vi.fn(),
      clear: vi.fn(),
    }),
    useNoteCapture: () => ({
      text: '',
      setText: vi.fn(),
      submitting: false,
      error: null,
      sendNote: vi.fn(),
    }),
  };
});

import { AuthenticatedShell } from './AuthenticatedShell';

afterEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/';
  document.body.innerHTML = '';
});

describe('AuthenticatedShell', () => {
  it('shows the display name, route links, and the current tab around the route content', () => {
    mocks.pathname = '/ask';
    render(
      <AuthenticatedShell>
        <div>Route content</div>
      </AuthenticatedShell>,
    );

    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Route content')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ask' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it.each(['/settings', '/integrations'])('hides the main tabs on %s', (pathname) => {
    mocks.pathname = pathname;
    render(
      <AuthenticatedShell>
        <div>Route content</div>
      </AuthenticatedShell>,
    );

    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
    expect(screen.getByText('Route content')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
  });

  it('navigates to Integrations and Settings from the More menu', () => {
    render(
      <AuthenticatedShell>
        <div />
      </AuthenticatedShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const integrations = screen.getByRole('menuitem', { name: 'Integrations' });
    const settings = screen.getByRole('menuitem', { name: 'Settings' });
    expect(integrations.getAttribute('href')).toBe('/integrations');
    expect(settings.getAttribute('href')).toBe('/settings');
  });

  it('calls sign out once from the More menu and closes the menu', () => {
    render(
      <AuthenticatedShell>
        <div />
      </AuthenticatedShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(mocks.signOutUser).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
