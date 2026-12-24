'use client';

import { CreditsProvider, subscribeToBrowserFocus, useAuth } from '@second-memory/ui';
import type { ReactNode } from 'react';

import { AuthenticatedShell } from '@/components/AuthenticatedShell';
import { SignInScreen } from '@/components/auth/SignInScreen';
import { getUserApiBaseUrl } from '@/lib/api/base-url';

type AuthenticatedLayoutProps = {
  children: ReactNode;
};

export function AuthenticatedLayout({ children }: AuthenticatedLayoutProps) {
  const { user, loading } = useAuth();

  if (!loading && !user) {
    return <SignInScreen />;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 p-6">
      <section className="w-full max-w-xl rounded-xl bg-white p-8 shadow-sm">
        <h1 className="mb-3 text-2xl font-semibold text-zinc-900">Second Memory</h1>
        {!loading && user ? (
          <CreditsProvider
            key={user.uid}
            user={user}
            baseUrl={getUserApiBaseUrl()}
            subscribeToFocus={subscribeToBrowserFocus}
          >
            <AuthenticatedShell>{children}</AuthenticatedShell>
          </CreditsProvider>
        ) : (
          <div className="flex justify-center py-8">
            <button
              type="button"
              disabled
              className="rounded-lg bg-zinc-200 px-4 py-2 text-sm font-medium text-zinc-500"
            >
              Loading…
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
