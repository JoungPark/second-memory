import type { ConnectionSummary } from '@second-memory/client-sdk';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CONNECTION_STATUS_COLORS, CONNECTION_STATUS_LABEL } from './presentation';

type ConnectionCardProps = {
  connection: ConnectionSummary;
  starting: boolean;
  syncing: boolean;
  busy: boolean;
  disconnecting: boolean;
  onSync: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
};

export function ConnectionCard({
  connection,
  starting,
  syncing,
  busy,
  disconnecting,
  onSync,
  onReconnect,
  onDisconnect,
}: ConnectionCardProps) {
  const active = connection.status === 'active';
  const needsReconnect = connection.status === 'needs_reauth' || connection.status === 'revoked';
  const statusColors = CONNECTION_STATUS_COLORS[connection.status];

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.email}>{connection.email}</Text>
        <Text style={[styles.status, statusColors]}>{CONNECTION_STATUS_LABEL[connection.status]}</Text>
      </View>
      <View style={styles.actions}>
        {active ? (
          <Pressable
            style={[styles.primaryButton, busy && styles.buttonDisabled]}
            disabled={busy}
            accessibilityRole="button"
            onPress={onSync}
          >
            {syncing ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.primaryButtonText}>Sync now</Text>
            )}
          </Pressable>
        ) : null}
        {needsReconnect ? (
          <Pressable
            style={[styles.secondaryButton, busy && styles.buttonDisabled]}
            disabled={busy}
            accessibilityRole="button"
            onPress={onReconnect}
          >
            {starting ? (
              <ActivityIndicator size="small" color="#18181b" />
            ) : (
              <Text style={styles.secondaryButtonText}>Reconnect</Text>
            )}
          </Pressable>
        ) : null}
        <Pressable
          style={[styles.secondaryButton, busy && styles.buttonDisabled]}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Disconnect Gmail for ${connection.email}`}
          onPress={onDisconnect}
        >
          {disconnecting ? (
            <ActivityIndicator size="small" color="#b91c1c" />
          ) : (
            <Text style={[styles.secondaryButtonText, styles.dangerText]}>Disconnect</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  email: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  status: {
    fontSize: 12,
    fontWeight: '600',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryButton: {
    minWidth: 92,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#18181b',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  secondaryButton: {
    minWidth: 92,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  dangerText: {
    color: '#b91c1c',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
