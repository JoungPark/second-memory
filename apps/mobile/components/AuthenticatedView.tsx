import { useState } from 'react';
import { type AppMode, PendingAskContextProvider, useAuth } from '@second-memory/ui';
import type { User } from 'firebase/auth';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AskScreen } from '@/components/AskScreen';
import { IntegrationsScreen } from '@/components/integrations/IntegrationsScreen';
import { ModeSwitch } from '@/components/ModeSwitch';
import { MoreScreen } from '@/components/MoreScreen';
import { RecentScreen } from '@/components/RecentScreen';
import { SearchScreen } from '@/components/SearchScreen';
import { SelfTalkScreen } from '@/components/SelfTalkScreen';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { signOutGoogle } from '@/lib/firebase/sign-in';

type AuthenticatedScreen = 'main' | 'more' | 'integrations' | 'settings';

function HamburgerIcon() {
  return (
    <View style={styles.hamburger}>
      <View style={styles.hamburgerLine} />
      <View style={styles.hamburgerLine} />
      <View style={styles.hamburgerLine} />
    </View>
  );
}

type AuthenticatedViewProps = {
  user: User;
};

export function AuthenticatedView({ user }: AuthenticatedViewProps) {
  const { signOutUser } = useAuth();
  const [screen, setScreen] = useState<AuthenticatedScreen>('main');
  const [mode, setMode] = useState<AppMode>('self-talk');
  const displayName = user.displayName ?? user.email ?? 'User';

  async function handleSignOut() {
    await signOutGoogle();
    await signOutUser();
  }

  const isMain = screen === 'main';

  return (
    <PendingAskContextProvider>
      <SafeAreaView
        style={[styles.container, !isMain && styles.hidden]}
        accessibilityElementsHidden={!isMain}
        importantForAccessibility={isMain ? 'auto' : 'no-hide-descendants'}
      >
        <Text style={styles.title}>Second Memory</Text>
        <View style={styles.account}>
          <View style={styles.header}>
            <Text style={styles.userName}>{displayName}</Text>
            <Pressable
              style={styles.moreButton}
              accessibilityRole="button"
              accessibilityLabel="More actions"
              onPress={() => setScreen('more')}
            >
              <HamburgerIcon />
            </Pressable>
          </View>
        </View>

        <ModeSwitch mode={mode} onModeChange={setMode} />

        <View style={styles.content}>
          <View
            style={[styles.tab, mode !== 'self-talk' && styles.hidden]}
            accessibilityElementsHidden={mode !== 'self-talk'}
            importantForAccessibility={mode === 'self-talk' ? 'auto' : 'no-hide-descendants'}
          >
            <SelfTalkScreen onAskAboutThese={() => setMode('ask')} />
          </View>
          <View
            style={[styles.tab, mode !== 'ask' && styles.hidden]}
            accessibilityElementsHidden={mode !== 'ask'}
            importantForAccessibility={mode === 'ask' ? 'auto' : 'no-hide-descendants'}
          >
            <AskScreen />
          </View>
          <View
            style={[styles.tab, mode !== 'search' && styles.hidden]}
            accessibilityElementsHidden={mode !== 'search'}
            importantForAccessibility={mode === 'search' ? 'auto' : 'no-hide-descendants'}
          >
            <SearchScreen />
          </View>
          <View
            style={[styles.tab, mode !== 'recent' && styles.hidden]}
            accessibilityElementsHidden={mode !== 'recent'}
            importantForAccessibility={mode === 'recent' ? 'auto' : 'no-hide-descendants'}
          >
            <RecentScreen active={mode === 'recent'} />
          </View>
        </View>
      </SafeAreaView>
      {screen === 'more' ? (
        <SafeAreaView style={styles.container}>
          <MoreScreen
            user={user}
            onBack={() => setScreen('main')}
            onOpenIntegrations={() => setScreen('integrations')}
            onOpenSettings={() => setScreen('settings')}
            onSignOut={() => void handleSignOut()}
          />
        </SafeAreaView>
      ) : null}
      {screen === 'integrations' ? (
        <SafeAreaView style={styles.container}>
          <IntegrationsScreen onBack={() => setScreen('main')} />
        </SafeAreaView>
      ) : null}
      {screen === 'settings' ? (
        <SafeAreaView style={styles.container}>
          <SettingsScreen user={user} onBack={() => setScreen('main')} />
        </SafeAreaView>
      ) : null}
    </PendingAskContextProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flex: 1,
    gap: 24,
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  account: {
    gap: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  userName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  moreButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    backgroundColor: '#ffffff',
  },
  hamburger: {
    width: 20,
    gap: 4,
  },
  hamburgerLine: {
    height: 2,
    borderRadius: 1,
    backgroundColor: '#18181b',
  },
  content: {
    flex: 1,
    minHeight: 0,
  },
  tab: {
    flex: 1,
    minHeight: 0,
  },
  hidden: {
    display: 'none',
  },
});
