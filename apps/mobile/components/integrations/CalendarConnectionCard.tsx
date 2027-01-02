import type { CalendarSyncResponse, ConnectionSummary } from '@second-memory/client-sdk';
import { formatCalendarSyncNotice, useCalendarConnection } from '@second-memory/ui';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CalendarPicker } from './CalendarPicker';
import { CalendarSyncResults } from './CalendarSyncResults';
import { CONNECTION_STATUS_COLORS, CONNECTION_STATUS_LABEL, noticeToneStyle } from './presentation';

type CalendarConnectionCardProps = {
  connection: ConnectionSummary;
  starting: boolean;
  globalBusy: boolean;
  disconnecting: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
  onNeedsReauth: (connectionId: string) => void;
};

export function CalendarConnectionCard({
  connection,
  starting,
  globalBusy,
  disconnecting,
  onReconnect,
  onDisconnect,
  onNeedsReauth,
}: CalendarConnectionCardProps) {
  const calendar = useCalendarConnection(connection.id, onNeedsReauth);
  const [lastSync, setLastSync] = useState<CalendarSyncResponse | null>(null);
  const active = connection.status === 'active';
  const needsReconnect = connection.status === 'needs_reauth' || connection.status === 'revoked';
  const localBusy = calendar.loadingCalendars || calendar.saving || calendar.syncing;
  const disabled = globalBusy || localBusy;
  const syncNotice = lastSync ? formatCalendarSyncNotice(lastSync) : null;
  const syncColors = syncNotice ? noticeToneStyle(syncNotice.tone) : null;

  async function handleSync() {
    setLastSync(null);
    const response = await calendar.syncNow();
    if (response) setLastSync(response);
  }

  function handlePickerToggle() {
    if (calendar.pickerOpen) calendar.closePicker();
    else void calendar.openPicker();
  }

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.email}>{connection.email}</Text>
        <Text style={[styles.status, CONNECTION_STATUS_COLORS[connection.status]]}>
          {CONNECTION_STATUS_LABEL[connection.status]}
        </Text>
      </View>
      <View style={styles.actions}>
        {active ? (
          <>
            <Pressable
              style={[styles.secondaryButton, disabled && styles.buttonDisabled]}
              disabled={disabled}
              accessibilityRole="button"
              onPress={handlePickerToggle}
            >
              <Text style={styles.secondaryButtonText}>
                {calendar.loadingCalendars ? 'Loading…' : calendar.pickerOpen ? 'Close picker' : 'Choose calendars'}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.primaryButton, disabled && styles.buttonDisabled]}
              disabled={disabled}
              accessibilityRole="button"
              onPress={() => void handleSync()}
            >
              {calendar.syncing ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>Sync now</Text>
              )}
            </Pressable>
          </>
        ) : null}
        {needsReconnect ? (
          <Pressable
            style={[styles.secondaryButton, disabled && styles.buttonDisabled]}
            disabled={disabled}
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
          style={[styles.secondaryButton, disabled && styles.buttonDisabled]}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Disconnect Google Calendar for ${connection.email}`}
          onPress={onDisconnect}
        >
          {disconnecting ? (
            <ActivityIndicator size="small" color="#b91c1c" />
          ) : (
            <Text style={[styles.secondaryButtonText, styles.dangerText]}>Disconnect</Text>
          )}
        </Pressable>
      </View>

      {calendar.saved ? <Text style={styles.savedText}>Calendar selection saved.</Text> : null}
      {calendar.error ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {calendar.error}
        </Text>
      ) : null}

      {active && calendar.pickerOpen ? (
        <CalendarPicker
          calendars={calendar.calendars}
          selectedIds={calendar.selectedIds}
          loading={calendar.loadingCalendars}
          saving={calendar.saving}
          onToggle={calendar.toggleCalendar}
          onSave={() => void calendar.saveSelection()}
          onClose={calendar.closePicker}
        />
      ) : null}

      {syncNotice && syncColors && !calendar.error ? (
        <View
          style={[styles.notice, { backgroundColor: syncColors.backgroundColor, borderColor: syncColors.borderColor }]}
          accessibilityRole={syncNotice.tone === 'error' ? 'alert' : 'text'}
        >
          <Text style={[styles.noticeText, { color: syncColors.color }]}>{syncNotice.message}</Text>
        </View>
      ) : null}
      {lastSync ? <CalendarSyncResults sync={lastSync} /> : null}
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
  savedText: {
    fontSize: 13,
    color: '#047857',
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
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
});
