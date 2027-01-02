import type { ConnectionSummary, GmailSyncResponse, GoogleIntegration } from '@second-memory/client-sdk';
import {
  connectionsForIntegration,
  disconnectIntegrationConfirmation,
  formatGmailSyncNotice,
  useConnections,
  useCredits,
} from '@second-memory/ui';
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

import { CalendarSection } from './CalendarSection';
import { ConnectionCard } from './ConnectionCard';
import { noticeToneStyle, type IntegrationNotice } from './presentation';
import { SyncMemories } from './SyncMemories';

type IntegrationsScreenProps = {
  onBack: () => void;
};

type PendingReturn = {
  integration: GoogleIntegration;
  connectionId?: string;
  baseline: ConnectionSummary[];
};

const INTEGRATION_LABELS: Record<GoogleIntegration, string> = {
  gmail: 'Gmail',
  calendar: 'Google Calendar',
};

function isActiveWithIntegration(connection: ConnectionSummary, integration: GoogleIntegration): boolean {
  return connection.status === 'active' && connectionsForIntegration([connection], integration).length > 0;
}

export function IntegrationsScreen({ onBack }: IntegrationsScreenProps) {
  const { refresh: refreshCredits } = useCredits();
  const [awaitingReturn, setAwaitingReturn] = useState(false);
  const [lastSync, setLastSync] = useState<GmailSyncResponse | null>(null);
  const [returnNotice, setReturnNotice] = useState<IntegrationNotice | null>(null);
  const pendingReturn = useRef<PendingReturn | null>(null);
  const previousAppState = useRef(AppState.currentState);

  const openInBrowser = useCallback((url: string) => {
    setLastSync(null);
    setReturnNotice(null);
    setAwaitingReturn(true);
    void Linking.openURL(url).catch(() => {
      pendingReturn.current = null;
      setAwaitingReturn(false);
      setReturnNotice({ message: 'Could not open the browser. Try again.', tone: 'error' });
    });
  }, []);

  const {
    connections,
    loading,
    error,
    starting,
    disconnecting,
    isDisconnecting,
    syncingId,
    syncError,
    refresh,
    startConnection,
    disconnectIntegration,
    markNeedsReauth,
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
    if (loading || !awaitingReturn) return;
    const pending = pendingReturn.current;
    if (!pending) return;
    const label = INTEGRATION_LABELS[pending.integration];
    if (pending.connectionId) {
      const target = connections.find((connection) => connection.id === pending.connectionId);
      if (!target || !isActiveWithIntegration(target, pending.integration)) return;
      pendingReturn.current = null;
      setAwaitingReturn(false);
      setReturnNotice({ message: `${label} reconnected.`, tone: 'success' });
      return;
    }
    const target = connections.find(
      (connection) =>
        isActiveWithIntegration(connection, pending.integration) &&
        !pending.baseline.some(
          (previous) => previous.id === connection.id && isActiveWithIntegration(previous, pending.integration),
        ),
    );
    if (!target) return;
    pendingReturn.current = null;
    setAwaitingReturn(false);
    setReturnNotice({ message: `${label} connected.`, tone: 'success' });
  }, [awaitingReturn, connections, loading]);

  const gmailConnections = connectionsForIntegration(connections, 'gmail');
  const calendarConnections = connectionsForIntegration(connections, 'calendar');
  const busy = starting || syncingId !== null || disconnecting.length > 0;
  const notice: IntegrationNotice | null = syncError
    ? { message: syncError, tone: 'error' }
    : lastSync
      ? formatGmailSyncNotice(lastSync)
      : returnNotice;
  const colors = notice ? noticeToneStyle(notice.tone) : null;

  async function handleConnect(integration: GoogleIntegration) {
    setLastSync(null);
    setReturnNotice(null);
    pendingReturn.current = { integration, baseline: connections };
    const started = await startConnection(undefined, integration);
    if (!started) {
      pendingReturn.current = null;
      setAwaitingReturn(false);
    }
  }

  async function handleReconnect(connectionId: string, integration: GoogleIntegration) {
    setLastSync(null);
    setReturnNotice(null);
    pendingReturn.current = { integration, connectionId, baseline: connections };
    const started = await startConnection(connectionId, integration);
    if (!started) {
      pendingReturn.current = null;
      setAwaitingReturn(false);
    }
  }

  async function handleSync(connectionId: string) {
    setLastSync(null);
    setReturnNotice(null);
    const response = await syncConnection(connectionId);
    refreshCredits();
    if (response) setLastSync(response);
  }

  function handleDisconnect(connection: ConnectionSummary, integration: GoogleIntegration) {
    const { title, message } = disconnectIntegrationConfirmation(connection, integration);
    const disconnect = () => {
      setLastSync(null);
      setReturnNotice(null);
      setAwaitingReturn(false);
      pendingReturn.current = null;
      void disconnectIntegration(connection.id, integration);
    };
    if (Platform.OS === 'web') {
      if (globalThis.confirm(`${title}\n\n${message}`)) disconnect();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: disconnect },
    ]);
  }

  const showGmailEmpty = !loading && !error && gmailConnections.length === 0;
  const showGmailInitialLoading = loading && gmailConnections.length === 0;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} accessibilityRole="button" onPress={onBack}>
          <Text style={styles.backButtonText}>← Back</Text>
        </Pressable>
        <Text style={styles.title}>Integrations</Text>
        <Text style={styles.subtitle}>
          Connect an account to capture selected information as memories. Each service can be disconnected on its own.
          Disconnecting the last service on a Google account revokes Second Memory&apos;s access to that account.
          Captured memories are kept.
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
              onPress={() => void handleConnect('gmail')}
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
            {showGmailInitialLoading ? (
              <Text style={styles.mutedText}>Loading connections…</Text>
            ) : showGmailEmpty ? (
              <Text style={styles.mutedText}>No Gmail account connected yet.</Text>
            ) : gmailConnections.length > 0 ? (
              <View style={styles.list}>
                {gmailConnections.map((connection) => (
                  <ConnectionCard
                    key={connection.id}
                    connection={connection}
                    starting={starting}
                    syncing={syncingId === connection.id}
                    busy={busy}
                    disconnecting={isDisconnecting(connection.id, 'gmail')}
                    onSync={() => void handleSync(connection.id)}
                    onReconnect={() => void handleReconnect(connection.id, 'gmail')}
                    onDisconnect={() => handleDisconnect(connection, 'gmail')}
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

        <CalendarSection
          connections={calendarConnections}
          loading={loading}
          loadError={error}
          starting={starting}
          globalBusy={busy}
          isDisconnecting={(connectionId) => isDisconnecting(connectionId, 'calendar')}
          onConnect={() => void handleConnect('calendar')}
          onReconnect={(connectionId) => void handleReconnect(connectionId, 'calendar')}
          onDisconnect={(connection) => handleDisconnect(connection, 'calendar')}
          onRetry={() => void refresh()}
          onNeedsReauth={markNeedsReauth}
        />
        <Text style={styles.browserHint}>
          Approve Google Calendar access in the browser, then return to the app. The connection list refreshes when you
          come back.
        </Text>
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
