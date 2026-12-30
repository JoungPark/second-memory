import type { OAuthConsentDetails } from '@second-memory/client-sdk';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  search: '',
  user: null as { displayName: string } | null,
  loading: false,
  signInWithGoogle: vi.fn(),
  signOutUser: vi.fn(),
  consent: {
    details: null as OAuthConsentDetails | null,
    loading: false,
    error: null as string | null,
    submitting: false,
    decide: vi.fn(),
    retry: vi.fn(),
  },
}));

const details: OAuthConsentDetails = {
  clientName: 'Claude',
  scopes: ['memories:read', 'memories:write'],
  resource: 'https://mcp.example.test',
  redirectUri: 'https://claude.example.test/callback',
  redirectHost: 'claude.example.test',
  expiresAt: '2026-12-31T00:10:00.000Z',
};

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mocks.search) }));
vi.mock('@/components/auth/LoginButton', () => ({
  LoginButton: () => <button type="button">Sign in with Google</button>,
}));
vi.mock('@second-memory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@second-memory/ui')>();
  return {
    ...actual,
    useAuth: () => ({
      user: mocks.user,
      loading: mocks.loading,
      signInWithGoogle: mocks.signInWithGoogle,
      signOutUser: mocks.signOutUser,
      getIdToken: vi.fn(),
    }),
    useOAuthConsent: vi.fn(() => mocks.consent),
  };
});

import { useOAuthConsent } from '@second-memory/ui';
import { ConsentScreen } from './ConsentScreen';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.search = 'request_id=req-1';
  mocks.user = { displayName: 'Alice' };
  mocks.loading = false;
  mocks.consent = {
    details,
    loading: false,
    error: null,
    submitting: false,
    decide: vi.fn(),
    retry: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('ConsentScreen', () => {
  it('reports a missing authorization request without loading consent details', () => {
    mocks.search = '';
    render(<ConsentScreen />);

    expect(screen.getByRole('heading', { name: 'Authorization request unavailable' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('missing a request');
    expect(useOAuthConsent).not.toHaveBeenCalled();
  });

  it('shows a sign-in action when the browser session is signed out', () => {
    mocks.user = null;
    render(<ConsentScreen />);

    expect(screen.getByRole('heading', { name: 'Sign in to connect an app' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeTruthy();
    expect(useOAuthConsent).not.toHaveBeenCalled();
  });

  it('waits for the Firebase session before loading consent details', () => {
    mocks.loading = true;
    render(<ConsentScreen />);

    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(useOAuthConsent).not.toHaveBeenCalled();
  });

  it('shows the client, redirect host, and scope descriptions and submits allow or deny', () => {
    render(<ConsentScreen />);

    expect(useOAuthConsent).toHaveBeenCalledWith('req-1');
    expect(screen.getByRole('heading', { name: 'Claude wants to access Second Memory' })).toBeTruthy();
    expect(screen.getByText('claude.example.test')).toBeTruthy();
    expect(screen.getByText('Read memories')).toBeTruthy();
    expect(screen.getByText('Read the memories saved in your Second Memory account.')).toBeTruthy();
    expect(screen.getByText('Save memories')).toBeTruthy();
    expect(screen.getByText('Save new memories to your Second Memory account.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(mocks.consent.decide).toHaveBeenNthCalledWith(1, true);
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(mocks.consent.decide).toHaveBeenNthCalledWith(2, false);
  });

  it('disables both actions while a decision is being submitted', () => {
    mocks.consent = { ...mocks.consent, submitting: true };
    render(<ConsentScreen />);

    expect((screen.getByRole('button', { name: 'Submitting…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Deny' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows loading and unavailable states for consent details', () => {
    mocks.consent = { ...mocks.consent, details: null, loading: true };
    const { rerender } = render(<ConsentScreen />);
    expect(screen.getByText('Loading authorization request…')).toBeTruthy();

    mocks.consent = {
      ...mocks.consent,
      details: null,
      loading: false,
      error: 'This authorization request is invalid or expired.',
    };
    rerender(<ConsentScreen />);
    expect(screen.getByRole('alert').textContent).toBe('This authorization request is invalid or expired.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.consent.retry).toHaveBeenCalledTimes(1);
  });

  it('shows a decision error without hiding the consent details', () => {
    mocks.consent = { ...mocks.consent, error: 'This authorization request is invalid or expired.' };
    render(<ConsentScreen />);

    expect(screen.getByRole('heading', { name: 'Claude wants to access Second Memory' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('This authorization request is invalid or expired.');
  });
});
