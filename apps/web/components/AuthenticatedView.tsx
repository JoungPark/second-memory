'use client';

import Link from 'next/link';
import { useState } from 'react';
import { type AppMode, PendingAskContextProvider, useAuth } from '@second-memory/ui';
import type { User } from 'firebase/auth';

import { AskScreen } from '@/components/AskScreen';
import { ModeSwitch } from '@/components/ModeSwitch';
import { RecentScreen } from '@/components/RecentScreen';
import { SearchScreen } from '@/components/SearchScreen';
import { SelfTalkScreen } from '@/components/SelfTalkScreen';
import { SettingsScreen } from '@/components/settings/SettingsScreen';

type AuthenticatedScreen = 'main' | 'settings';

type AuthenticatedViewProps = {
  user: User;
};

export function AuthenticatedView({ user }: AuthenticatedViewProps) {
  const { signOutUser } = useAuth();
  const [screen, setScreen] = useState<AuthenticatedScreen>('main');
  const [mode, setMode] = useState<AppMode>('self-talk');
  const displayName = user.displayName ?? user.email ?? 'User';

  return (
    <PendingAskContextProvider>
      <div hidden={screen !== 'main'} className={screen === 'main' ? 'flex flex-col gap-6' : 'hidden'}>
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-zinc-900">{displayName}</p>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/integrations"
                className="self-start rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 sm:self-auto"
              >
                Integrations
              </Link>
              <button
                type="button"
                onClick={() => setScreen('settings')}
                className="self-start rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 sm:self-auto"
              >
                Settings
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="self-start rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 sm:self-auto"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>

        <ModeSwitch mode={mode} onModeChange={setMode} />

        <div hidden={mode !== 'self-talk'} className={mode === 'self-talk' ? undefined : 'hidden'}>
          <SelfTalkScreen onAskAboutThese={() => setMode('ask')} />
        </div>
        <div hidden={mode !== 'ask'} className={mode === 'ask' ? undefined : 'hidden'}>
          <AskScreen />
        </div>
        <div hidden={mode !== 'search'} className={mode === 'search' ? undefined : 'hidden'}>
          <SearchScreen />
        </div>
        <div hidden={mode !== 'recent'} className={mode === 'recent' ? undefined : 'hidden'}>
          <RecentScreen active={mode === 'recent'} />
        </div>
      </div>
      {screen === 'settings' ? <SettingsScreen user={user} onBack={() => setScreen('main')} /> : null}
    </PendingAskContextProvider>
  );
}
