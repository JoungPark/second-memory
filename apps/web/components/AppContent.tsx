'use client';

import { CreditsProvider, SharedWelcome, subscribeToBrowserFocus, useAuth } from '@second-memory/ui';

import { AuthenticatedView } from '@/components/AuthenticatedView';
import { LoginButton } from '@/components/auth/LoginButton';
import { getUserApiBaseUrl } from '@/lib/api/base-url';

export function AppContent() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <button
          type="button"
          disabled
          className="rounded-lg bg-zinc-200 px-4 py-2 text-sm font-medium text-zinc-500"
        >
          Loading…
        </button>
      </div>
    );
  }

  if (user) {
    return (
      <CreditsProvider
        key={user.uid}
        user={user}
        baseUrl={getUserApiBaseUrl()}
        subscribeToFocus={subscribeToBrowserFocus}
      >
        <AuthenticatedView user={user} />
      </CreditsProvider>
    );
  }

  return (
    <>
      <SharedWelcome>
        {(message) => <p className="mb-6 text-zinc-700">{message}</p>}
      </SharedWelcome>
      <LoginButton />
    </>
  );
}
