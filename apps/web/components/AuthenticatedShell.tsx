'use client';

import { PendingAskContextProvider, useAuth } from '@second-memory/ui';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { MoreMenu } from '@/components/MoreMenu';
import { ModeSwitch } from '@/components/ModeSwitch';
import { AskChatProvider } from '@/components/providers/AskChatProvider';
import { MemorySearchProvider } from '@/components/providers/MemorySearchProvider';
import { SelfTalkProvider } from '@/components/providers/SelfTalkProvider';

const MAIN_TAB_PATHS = new Set(['/', '/ask', '/search', '/recent']);

export function AuthenticatedShell({ children }: { children: ReactNode }) {
  const { user, signOutUser } = useAuth();
  const pathname = usePathname();

  if (!user) {
    return null;
  }

  const displayName = user.displayName ?? user.email ?? 'User';
  const showTabs = MAIN_TAB_PATHS.has(pathname);

  return (
    <PendingAskContextProvider>
      <AskChatProvider>
        <MemorySearchProvider>
          <SelfTalkProvider>
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-medium text-zinc-900">{displayName}</p>
                  <MoreMenu
                    items={[
                      { key: 'integrations', label: 'Integrations', href: '/integrations' },
                      { key: 'settings', label: 'Settings', href: '/settings' },
                      { key: 'sign-out', label: 'Sign out', tone: 'danger', onSelect: () => void signOutUser() },
                    ]}
                  />
                </div>
              </div>
              {showTabs ? <ModeSwitch /> : null}
              {children}
            </div>
          </SelfTalkProvider>
        </MemorySearchProvider>
      </AskChatProvider>
    </PendingAskContextProvider>
  );
}
