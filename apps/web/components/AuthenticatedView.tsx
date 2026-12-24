'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { type AppMode, PendingAskContextProvider, useAuth } from '@second-memory/ui';
import type { User } from 'firebase/auth';

import { AskScreen } from '@/components/AskScreen';
import { MoreMenu } from '@/components/MoreMenu';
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
  const router = useRouter();
  const [screen, setScreen] = useState<AuthenticatedScreen>('main');
  const [mode, setMode] = useState<AppMode>('self-talk');
  const displayName = user.displayName ?? user.email ?? 'User';

  return (
    <PendingAskContextProvider>
      <div hidden={screen !== 'main'} className={screen === 'main' ? 'flex flex-col gap-6' : 'hidden'}>
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-zinc-900">{displayName}</p>
            <MoreMenu
              items={[
                { key: 'integrations', label: 'Integrations', onSelect: () => router.push('/integrations') },
                { key: 'settings', label: 'Settings', onSelect: () => setScreen('settings') },
                { key: 'sign-out', label: 'Sign out', tone: 'danger', onSelect: () => void signOutUser() },
              ]}
            />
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
