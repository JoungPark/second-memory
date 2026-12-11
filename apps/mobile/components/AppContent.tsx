import { CreditsProvider, subscribeToBrowserFocus, useAuth } from '@second-memory/ui';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';

import { AuthenticatedView } from '@/components/AuthenticatedView';
import { SignInScreen } from '@/components/SignInScreen';
import { getUserApiBaseUrl } from '@/lib/api/base-url';

function subscribeToFocus(refresh: () => void): () => void {
  if (Platform.OS === 'web') return subscribeToBrowserFocus(refresh);

  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') refresh();
  });
  return () => subscription.remove();
}

export function AppContent() {
  const { user, loading } = useAuth();

  if (!loading && !user) {
    return <SignInScreen />;
  }

  return (
    <View style={styles.container}>
      {!loading && user ? (
        <CreditsProvider key={user.uid} user={user} baseUrl={getUserApiBaseUrl()} subscribeToFocus={subscribeToFocus}>
          <AuthenticatedView user={user} />
        </CreditsProvider>
      ) : (
        <View style={styles.loading}>
          <ActivityIndicator size="small" color="#71717a" />
        </View>
      )}
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    paddingTop: 60,
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
