import { useState } from 'react';
import { type AppMode, PendingAskContextProvider, useAuth } from '@second-memory/ui';
import type { User } from 'firebase/auth';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AskScreen } from '@/components/AskScreen';
import { CreditsHeader } from '@/components/CreditsHeader';
import { ModeSwitch } from '@/components/ModeSwitch';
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

  if (screen === 'settings') {
    return (
      <SafeAreaView style={styles.container}>
        <SettingsScreen user={user} onBack={() => setScreen('main')} />
      </SafeAreaView>
    );
  }

  return (
    <PendingAskContextProvider>
      <SafeAreaView style={styles.container}>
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
          <CreditsHeader />
        </View>

        <ModeSwitch mode={mode} onModeChange={setMode} />

        <View style={styles.content}>
          {mode === 'self-talk' ? (
            <SelfTalkScreen onAskAboutThese={() => setMode('ask')} />
          ) : mode === 'ask' ? (
            <AskScreen />
          ) : (
            <SearchScreen />
          )}
        </View>
      </SafeAreaView>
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
});
