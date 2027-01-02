import type { ConnectionSummary } from '@second-memory/client-sdk';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CalendarConnectionCard } from './CalendarConnectionCard';

type CalendarSectionProps = {
  connections: ConnectionSummary[];
  loading: boolean;
  loadError: string | null;
  starting: boolean;
  globalBusy: boolean;
  isDisconnecting: (connectionId: string) => boolean;
  onConnect: () => void;
  onReconnect: (connectionId: string) => void;
  onDisconnect: (connection: ConnectionSummary) => void;
  onRetry: () => void;
  onNeedsReauth: (connectionId: string) => void;
};

export function CalendarSection({
  connections,
  loading,
  loadError,
  starting,
  globalBusy,
  isDisconnecting,
  onConnect,
  onReconnect,
  onDisconnect,
  onRetry,
  onNeedsReauth,
}: CalendarSectionProps) {
  const showInitialLoading = loading && connections.length === 0;
  const showEmpty = !loading && !loadError && connections.length === 0;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Google Calendar</Text>
          <Text style={styles.sectionHint}>
            Choose calendars you own and sync events manually. Shared calendars are not imported, and syncing uses no
            credits.
          </Text>
        </View>
        <Pressable
          style={[styles.primaryButton, globalBusy && styles.buttonDisabled]}
          disabled={globalBusy}
          accessibilityRole="button"
          onPress={onConnect}
        >
          {starting ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Text style={styles.primaryButtonText}>Connect Google Calendar</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.panel}>
        {loadError ? (
          <View style={styles.errorBlock}>
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable accessibilityRole="button" onPress={onRetry}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}
        {showInitialLoading ? (
          <Text style={styles.mutedText}>Loading connections…</Text>
        ) : showEmpty ? (
          <Text style={styles.mutedText}>No Google Calendar account connected yet.</Text>
        ) : connections.length > 0 ? (
          <View style={styles.list}>
            {connections.map((connection) => (
              <CalendarConnectionCard
                key={connection.id}
                connection={connection}
                starting={starting}
                globalBusy={globalBusy}
                disconnecting={isDisconnecting(connection.id)}
                onReconnect={() => onReconnect(connection.id)}
                onDisconnect={() => onDisconnect(connection)}
                onNeedsReauth={onNeedsReauth}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
