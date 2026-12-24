import type { GmailSyncResponse } from '@second-memory/client-sdk';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

export function SyncMemories({ sync }: { sync: GmailSyncResponse }) {
  if (sync.captured.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>New memories</Text>
      <View style={styles.list}>
        {sync.captured.map((memory) => (
          <View key={memory.memoryId} style={styles.card}>
            <Text style={styles.date}>{new Date(memory.occurredAt).toLocaleString()}</Text>
            <Text style={styles.subject}>{memory.subject || memory.sender || 'Email memory'}</Text>
            {memory.subject && memory.sender ? <Text style={styles.sender}>{memory.sender}</Text> : null}
            <Text style={styles.preview}>{memory.preview}</Text>
            <Pressable
              style={styles.link}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(memory.sourceUrl)}
            >
              <Text style={styles.linkText}>Open in Gmail</Text>
            </Pressable>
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
    gap: 4,
  },
  date: {
    fontSize: 12,
    color: '#71717a',
  },
  subject: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  sender: {
    fontSize: 12,
    color: '#71717a',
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
