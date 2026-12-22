'use client';

import { useState } from 'react';
import { type AppMode, PendingAskContextProvider, useAuth } from '@second-memory/ui';
import type { User } from 'firebase/auth';

import { AskScreen } from '@/components/AskScreen';
import { CreditsHeader } from '@/components/CreditsHeader';
import { ModeSwitch } from '@/components/ModeSwitch';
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

  if (screen === 'settings') {
    return <SettingsScreen user={user} onBack={() => setScreen('main')} />;
  }

  return (
    <PendingAskContextProvider>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-zinc-900">{displayName}</p>
            <div className="flex flex-wrap gap-2">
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
          <CreditsHeader />
        </div>

        <ModeSwitch mode={mode} onModeChange={setMode} />

        {mode === 'self-talk' ? (
          <SelfTalkScreen onAskAboutThese={() => setMode('ask')} />
        ) : mode === 'ask' ? (
          <AskScreen />
        ) : (
          <SearchScreen />
        )}
      </div>
    </PendingAskContextProvider>
  );
}
