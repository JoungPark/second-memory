'use client';

import Link from 'next/link';
import { useAuth } from '@second-memory/ui';

import { CreditBalances } from '@/components/CreditBalances';
import { ConnectedApps } from '@/components/settings/ConnectedApps';
import { SettingsSection } from '@/components/settings/SettingsSection';

export function SettingsScreen() {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  const displayName = user.displayName ?? user.email ?? 'User';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link href="/" className="self-start text-sm font-semibold text-zinc-600 transition hover:text-zinc-900">
          ← Back
        </Link>
        <h1 className="text-xl font-semibold text-zinc-900">Settings</h1>
      </div>

      <div className="flex flex-col gap-5">
        <SettingsSection title="Account">
          <p className="text-sm font-medium text-zinc-900">{displayName}</p>
          {user.email ? <p className="mt-0.5 text-sm text-zinc-500">{user.email}</p> : null}
        </SettingsSection>
        <SettingsSection title="Credits">
          <CreditBalances />
        </SettingsSection>
        <SettingsSection title="Connected apps">
          <ConnectedApps />
        </SettingsSection>
      </div>
    </div>
  );
}
