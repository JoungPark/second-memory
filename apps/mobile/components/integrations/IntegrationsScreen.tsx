import type { ConnectionSummary, GmailSyncResponse } from '@second-memory/client-sdk';
import { formatGmailSyncNotice, useConnections, useCredits } from '@second-memory/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ConnectionCard } from './ConnectionCard';
import { SyncMemories } from './SyncMemories';

type IntegrationsScreenProps = {
  onBack: () => void;
};

type Tone = 'success' | 'warning' | 'error';

type Notice = {
  message: string;
  tone: Tone;
};

function hasActiveConnection(connections: ConnectionSummary[], id: string): boolean {
  return connections.some((connection) => connection.id === id && connection.status === 'active');
}

function noticeStyle(tone: Tone) {
  switch (tone) {
    case 'success':
      return { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0', color: '#065f46' };
    case 'warning':
      return { backgroundColor: '#fffbeb', borderColor: '#fde68a', color: '#92400e' };
    case 'error':
      return { backgroundColor: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c' };
  }
}

export function IntegrationsScreen({ onBack }: IntegrationsScreenProps) {
  const { refresh: refreshCredits } = useCredits();
  const [awaitingReturn, setAwaitingReturn] = useState(false);
  const [lastSync, setLastSync] = useState<GmailSyncResponse | null>(null);
  const [returnNotice, setReturnNotice] = useState<Notice | null>(null);
  const previousConnections = useRef<ConnectionSummary[] | null>(null);
  const previousAppState = useRef(AppState.currentState);

  const openInBrowser = useCallback((url: string) => {
    setLastSync(null);
    setReturnNotice(null);
    setAwaitingReturn(true);
    void Linking.openURL(url).catch(() => {
      setAwaitingReturn(false);
      setReturnNotice({ message: 'Could not open the browser. Try again.', tone: 'error' });
    });
  }, []);

  const {
    connections,
    loading,
    error,
    starting,
    disconnectingId,
    syncingId,
    syncError,
    refresh,
    startConnection,
    disconnectConnection,
    syncConnection,
  } = useConnections(openInBrowser);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const previous = previousAppState.current;
      previousAppState.current = state;
      if (state === 'active' && previous !== 'active') {
        void refresh();
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  useEffect(() => {
    if (loading) return;
    const previous = previousConnections.current;
    previousConnections.current = connections;
    if (!awaitingReturn || !previous) return;
    const connection = connections.find(
      (candidate) => candidate.status === 'active' && !hasActiveConnection(previous, candidate.id),
    );
    if (!connection) return;
    setAwaitingReturn(false);
    const existed = previous.some((candidate) => candidate.id === connection.id);
    setReturnNotice({ message: existed ? 'Gmail reconnected.' : 'Gmail connected.', tone: 'success' });
  }, [awaitingReturn, connections, loading]);

  const busy = starting || syncingId !== null || disconnectingId !== null;
  const notice: Notice | null = syncError
    ? { message: syncError, tone: 'error' }
    : lastSync
      ? formatGmailSyncNotice(lastSync)
      : returnNotice;
  const colors = notice ? noticeStyle(notice.tone) : null;

  async function handleConnect() {
    setLastSync(null);
    setReturnNotice(null);
    await startConnection();
  }

  async function handleReconnect(connectionId: string) {
    setLastSync(null);
    setReturnNotice(null);
    await startConnection(connectionId);
  }

  async function handleSync(connectionId: string) {
    setLastSync(null);
    setReturnNotice(null);
    const response = await syncConnection(connectionId);
    refreshCredits();
    if (response) setLastSync(response);
  }

  function handleDisconnect(connection: ConnectionSummary) {
    const disconnect = () => {
      setLastSync(null);
      setReturnNotice(null);
      setAwaitingReturn(false);
      void disconnectConnection(connection.id);
    };
    const title = 'Disconnect Gmail?';
    const message = `This removes ${connection.email} and revokes Google access.`;
    if (Platform.OS === 'web') {
      if (globalThis.confirm(message)) disconnect();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: disconnect },
    ]);
  }

  const showEmpty = !loading && !error && connections.length === 0;
  const showInitialLoading = loading && connections.length === 0;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} accessibilityRole="button" onPress={onBack}>
          <Text style={styles.backButtonText}>← Back</Text>
        </Pressable>
        <Text style={styles.title}>Integrations</Text>
        <Text style={styles.subtitle}>
          Connect an account to capture selected information as memories. Remove access any time.
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {notice && colors ? (
          <View
            style={[styles.notice, { backgroundColor: colors.backgroundColor, borderColor: colors.borderColor }]}
            accessibilityRole={notice.tone === 'error' ? 'alert' : 'text'}
          >
            <Text style={[styles.noticeText, { color: colors.color }]}>{notice.message}</Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Gmail</Text>
              <Text style={styles.sectionHint}>
                Link one or more Google accounts. Apply the <Text style={styles.labelName}>second-memory</Text> label to
                emails you want captured.
              </Text>
            </View>
            <Pressable
              style={[styles.primaryButton, busy && styles.buttonDisabled]}
              disabled={busy}
              accessibilityRole="button"
              onPress={() => void handleConnect()}
            >
              {starting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>Connect Gmail</Text>
              )}
            </Pressable>
          </View>

          <View style={styles.panel}>
            {error ? (
              <View style={styles.errorBlock}>
                <Text style={styles.errorText}>{error}</Text>
                <Pressable accessibilityRole="button" onPress={() => void refresh()}>
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            {showInitialLoading ? (
              <Text style={styles.mutedText}>Loading connections…</Text>
            ) : showEmpty ? (
              <Text style={styles.mutedText}>No Gmail account connected yet.</Text>
            ) : connections.length > 0 ? (
              <View style={styles.list}>
                {connections.map((connection) => (
                  <ConnectionCard
                    key={connection.id}
                    connection={connection}
                    starting={starting}
                    syncing={syncingId === connection.id}
                    busy={busy}
                    disconnecting={disconnectingId === connection.id}
                    onSync={() => void handleSync(connection.id)}
                    onReconnect={() => void handleReconnect(connection.id)}
                    onDisconnect={() => handleDisconnect(connection)}
                  />
                ))}
              </View>
            ) : null}
          </View>
          <Text style={styles.browserHint}>
            Approve Gmail access in the browser, then return to the app. The connection list refreshes when you come
            back.
          </Text>
        </View>

        {lastSync ? <SyncMemories sync={lastSync} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 16,
    minHeight: 0,
  },
  header: {
    gap: 8,
  },
  backButton: {
    alignSelf: 'flex-start',
  },
  backButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3f3f46',
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#18181b',
  },
  subtitle: {
    fontSize: 13,
    color: '#71717a',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 20,
    paddingBottom: 16,
  },
  notice: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: {
    fontSize: 13,
  },
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionHeading: {
    flex: 1,
    minWidth: 180,
    gap: 4,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  sectionHint: {
    fontSize: 12,
    color: '#71717a',
  },
  labelName: {
    fontWeight: '600',
    color: '#3f3f46',
  },
  primaryButton: {
    minWidth: 128,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#18181b',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  panel: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  list: {
    gap: 8,
  },
  mutedText: {
    fontSize: 13,
    color: '#71717a',
  },
  errorBlock: {
    gap: 4,
    marginBottom: 8,
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
  },
  retryText: {
    alignSelf: 'flex-start',
    fontSize: 13,
    fontWeight: '600',
    color: '#3f3f46',
    textDecorationLine: 'underline',
  },
  browserHint: {
    fontSize: 12,
    color: '#71717a',
  },
});
