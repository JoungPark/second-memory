import type { SelectableCalendar } from '@second-memory/client-sdk';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

type CalendarPickerProps = {
  calendars: SelectableCalendar[];
  selectedIds: ReadonlySet<string>;
  loading: boolean;
  saving: boolean;
  onToggle: (calendarId: string) => void;
  onSave: () => void;
  onClose: () => void;
};

export function CalendarPicker({
  calendars,
  selectedIds,
  loading,
  saving,
  onToggle,
  onSave,
  onClose,
}: CalendarPickerProps) {
  return (
    <View style={styles.panel}>
      {loading ? (
        <Text style={styles.mutedText}>Loading calendars…</Text>
      ) : (
        <>
          <Text style={styles.hint}>Only calendars you own are listed. Shared calendars are not imported.</Text>
          {calendars.length === 0 ? (
            <Text style={styles.mutedText}>No calendars with owner access were found.</Text>
          ) : (
            <View style={styles.list}>
              {calendars.map((calendar) => {
                const checked = selectedIds.has(calendar.id);
                return (
                  <Pressable
                    key={calendar.id}
                    style={styles.option}
                    disabled={saving}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked, disabled: saving }}
                    accessibilityLabel={calendar.summary}
                    onPress={() => onToggle(calendar.id)}
                  >
                    <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                      {checked ? <View style={styles.checkboxMark} /> : null}
                    </View>
                    <Text style={styles.optionText}>{calendar.summary}</Text>
                    {calendar.primary ? <Text style={styles.primaryBadge}>Primary</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          )}
          <View style={styles.actions}>
            <Pressable
              style={[styles.saveButton, (saving || loading) && styles.buttonDisabled]}
              disabled={saving || loading}
              accessibilityRole="button"
              onPress={onSave}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.saveButtonText}>Save selection</Text>
              )}
            </Pressable>
            <Pressable
              style={[styles.cancelButton, saving && styles.buttonDisabled]}
              disabled={saving}
              accessibilityRole="button"
              onPress={onClose}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 10,
  },
  hint: {
    fontSize: 12,
    color: '#71717a',
  },
  mutedText: {
    fontSize: 13,
    color: '#71717a',
  },
  list: {
    gap: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkbox: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#a1a1aa',
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  checkboxChecked: {
    borderColor: '#18181b',
    backgroundColor: '#18181b',
  },
  checkboxMark: {
    width: 8,
    height: 8,
    borderRadius: 2,
    backgroundColor: '#ffffff',
  },
  optionText: {
    flexShrink: 1,
    fontSize: 14,
    color: '#27272a',
  },
  primaryBadge: {
    borderRadius: 4,
    backgroundColor: '#e4e4e7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 12,
    fontWeight: '600',
    color: '#3f3f46',
    overflow: 'hidden',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  saveButton: {
    minWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#18181b',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  saveButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
