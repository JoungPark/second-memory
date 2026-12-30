'use client';

import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { useAuth } from '@second-memory/ui';

import { LoginButton } from '@/components/auth/LoginButton';
import { ConsentPrompt } from './ConsentPrompt';

export function ConsentCard({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 p-6">
      <section className="w-full max-w-xl rounded-xl bg-white p-8 shadow-sm">{children}</section>
    </main>
  );
}

export function ConsentScreen() {
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();
  const requestId = searchParams.get('request_id')?.trim() ?? '';

  if (!requestId) {
    return (
      <ConsentCard>
        <h1 className="text-xl font-semibold text-zinc-900">Authorization request unavailable</h1>
        <p role="alert" className="mt-2 text-sm text-zinc-600">
          This authorization link is missing a request. Return to the app and try connecting again.
        </p>
      </ConsentCard>
    );
  }

  if (loading) {
    return (
      <ConsentCard>
        <h1 className="text-xl font-semibold text-zinc-900">Connect an app</h1>
        <p className="mt-2 text-sm text-zinc-600">Loading…</p>
      </ConsentCard>
    );
  }

  if (!user) {
    return (
      <ConsentCard>
        <h1 className="text-xl font-semibold text-zinc-900">Sign in to connect an app</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Sign in with your Second Memory account to review what this app is requesting.
        </p>
        <div className="mt-5">
          <LoginButton />
        </div>
      </ConsentCard>
    );
  }

  return (
    <ConsentCard>
      <ConsentPrompt requestId={requestId} />
    </ConsentCard>
  );
}
