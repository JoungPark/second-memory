import type { CalendarSyncCalendarResult, CalendarSyncResponse } from '@second-memory/client-sdk';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

function calendarStatusLabel(status: CalendarSyncCalendarResult['status']): string {
  switch (status) {
    case 'completed':
      return 'Completed';
    case 'remaining':
      return 'More work remaining';
    case 'failed':
      return 'Failed';
  }
}

export function CalendarSyncResults({ sync }: { sync: CalendarSyncResponse }) {
  if (sync.calendars.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Sync results</Text>
      <View style={styles.list}>
        {sync.calendars.map((calendar) => (
          <View key={calendar.calendarId} style={styles.card}>
            <View style={styles.header}>
              <Text style={styles.name}>{calendar.summary || calendar.calendarId}</Text>
              <Text style={styles.status}>{calendarStatusLabel(calendar.status)}</Text>
            </View>
            <Text style={styles.counts}>
              Created {calendar.created} · Updated {calendar.updated} · Removed {calendar.removed} · Unchanged{' '}
              {calendar.unchanged} · Remaining {calendar.remaining}
            </Text>
            {calendar.captured.length > 0 ? (
              <View style={styles.captured}>
                <Text style={styles.capturedHeading}>New memories</Text>
                {calendar.captured.map((memory) => (
                  <View key={memory.memoryId} style={styles.memory}>
                    <Text style={styles.date}>{new Date(memory.startAt).toLocaleString()}</Text>
                    <Text style={styles.title}>{memory.title}</Text>
                    <Text style={styles.preview}>{memory.preview}</Text>
                    {memory.sourceUrl ? (
                      <Pressable
                        style={styles.link}
                        accessibilityRole="link"
                        onPress={() => void Linking.openURL(memory.sourceUrl)}
                      >
                        <Text style={styles.linkText}>Open in Google Calendar</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  heading: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  list: {
    gap: 8,
  },
  card: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  name: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  status: {
    fontSize: 12,
    fontWeight: '600',
    color: '#71717a',
  },
  counts: {
    fontSize: 12,
    color: '#71717a',
  },
  captured: {
    gap: 6,
  },
  capturedHeading: {
    fontSize: 12,
    fontWeight: '600',
    color: '#71717a',
  },
  memory: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 4,
  },
  date: {
    fontSize: 12,
    color: '#71717a',
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  preview: {
    fontSize: 14,
    color: '#3f3f46',
  },
  link: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#3f3f46',
    textDecorationLine: 'underline',
  },
});
