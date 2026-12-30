import type { OAuthGrantSummary } from '@second-memory/client-sdk';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  grants: [] as OAuthGrantSummary[],
  loading: false,
  error: null as string | null,
  revokingId: null as string | null,
  refresh: vi.fn(),
  revokeGrant: vi.fn(),
}));

vi.mock('@second-memory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@second-memory/ui')>();
  return {
    ...actual,
    useOAuthGrants: () => ({
      grants: mocks.grants,
      loading: mocks.loading,
      error: mocks.error,
      revokingId: mocks.revokingId,
      refresh: mocks.refresh,
      revokeGrant: mocks.revokeGrant,
    }),
  };
});

import { ConnectedApps } from './ConnectedApps';

const grant: OAuthGrantSummary = {
  grantId: '00000000-0000-4000-8000-000000000043',
  clientId: 'https://claude.example.test/client.json',
  clientName: 'Claude',
  scopes: ['memories:read', 'memories:write'],
  resource: 'https://mcp.example.test',
  createdAt: '2026-12-30T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.grants = [grant];
  mocks.loading = false;
  mocks.error = null;
  mocks.revokingId = null;
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('ConnectedApps', () => {
  it('shows a loading state', () => {
    mocks.grants = [];
    mocks.loading = true;
    render(<ConnectedApps />);

    expect(screen.getByText('Loading connected apps…')).toBeTruthy();
  });

  it('shows an empty state when no apps are connected', () => {
    mocks.grants = [];
    render(<ConnectedApps />);

    expect(screen.getByText(/No connected apps yet/)).toBeTruthy();
  });

  it('lists connected apps with granted scopes and connection date and revokes them', () => {
    render(<ConnectedApps />);

    expect(screen.getByText('Claude')).toBeTruthy();
    expect(screen.getByText('Read memories, Save memories')).toBeTruthy();
    const time = screen.getByText(/Connected/).querySelector('time');
    expect(time?.getAttribute('datetime')).toBe(grant.createdAt);
    expect(time?.textContent).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Revoke Claude' }));
    expect(mocks.revokeGrant).toHaveBeenCalledWith(grant.grantId);
  });

  it('disables the revoke action for the grant being revoked', () => {
    mocks.revokingId = grant.grantId;
    render(<ConnectedApps />);

    const button = screen.getByRole('button', { name: 'Revoke Claude' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Revoking…');
  });

  it('shows a load error with retry when no apps are loaded', () => {
    mocks.grants = [];
    mocks.error = 'Failed to load connected apps';
    render(<ConnectedApps />);

    expect(screen.getByRole('alert').textContent).toBe('Failed to load connected apps');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps loaded apps visible when revocation fails', () => {
    mocks.error = 'Failed to revoke connected app';
    render(<ConnectedApps />);

    expect(screen.getByRole('alert').textContent).toBe('Failed to revoke connected app');
    expect(screen.getByText('Claude')).toBeTruthy();
  });
});
