import { useState } from 'react';
import { type AppMode, PendingAskContextProvider, useAuth } from '@second-memory/ui';
import type { User } from 'firebase/auth';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AskScreen } from '@/components/AskScreen';
import { ModeSwitch } from '@/components/ModeSwitch';
import { RecentScreen } from '@/components/RecentScreen';
import { SearchScreen } from '@/components/SearchScreen';
import { SelfTalkScreen } from '@/components/SelfTalkScreen';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { signOutGoogle } from '@/lib/firebase/sign-in';

type AuthenticatedScreen = 'main' | 'settings';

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
            <View style={styles.headerActions}>
              <Pressable style={styles.headerButton} onPress={() => setScreen('settings')}>
                <Text style={styles.headerButtonText}>Settings</Text>
              </Pressable>
              <Pressable style={styles.headerButton} onPress={() => void handleSignOut()}>
                <Text style={styles.headerButtonText}>Sign out</Text>
              </Pressable>
            </View>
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerButton: {
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
  },
  headerButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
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
