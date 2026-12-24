import { fireEvent, render, screen } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  signOutUser: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@second-memory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@second-memory/ui')>();
  return { ...actual, useAuth: () => ({ signOutUser: mocks.signOutUser }) };
});
vi.mock('@/components/SelfTalkScreen', () => ({ SelfTalkScreen: () => <div>Self-talk screen</div> }));
vi.mock('@/components/AskScreen', () => ({ AskScreen: () => <div>Ask screen</div> }));
vi.mock('@/components/SearchScreen', () => ({ SearchScreen: () => <div>Search screen</div> }));
vi.mock('@/components/RecentScreen', () => ({ RecentScreen: () => <div>Recent screen</div> }));
vi.mock('@/components/settings/SettingsScreen', () => ({
  SettingsScreen: ({ onBack }: { onBack: () => void }) => (
    <div>
      Settings screen
      <button type="button" onClick={onBack}>
        Back
      </button>
    </div>
  ),
}));

import { AuthenticatedView } from './AuthenticatedView';

const user = { displayName: 'Alice', email: 'alice@example.com' } as User;

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

describe('AuthenticatedView header', () => {
  it('keeps the display name visible and moves header actions under More', () => {
    render(<AuthenticatedView user={user} />);
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Integrations' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
  });

  it('navigates to /integrations from the More menu', () => {
    render(<AuthenticatedView user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Integrations' }));
    expect(mocks.push).toHaveBeenCalledWith('/integrations');
    expect(mocks.signOutUser).not.toHaveBeenCalled();
  });

  it('opens Settings from the More menu and can return', () => {
    render(<AuthenticatedView user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    expect(screen.getByText('Settings screen')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
    expect(screen.queryByText('Settings screen')).toBeNull();
  });

  it('calls sign out once from the More menu', () => {
    render(<AuthenticatedView user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(mocks.signOutUser).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
