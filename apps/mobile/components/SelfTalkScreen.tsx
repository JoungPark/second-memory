import { type CapturedNote, useNoteCapture, usePendingAskContext } from '@second-memory/ui';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { useKeyboardBottomInset } from '@/lib/useKeyboardBottomInset';

type RelatedMemoriesCard = {
  savedNote: CapturedNote;
};

export function SelfTalkScreen({ onAskAboutThese }: { onAskAboutThese: () => void }) {
  const { recent, text, setText, submitting, error, sendNote } = useNoteCapture();
  const { setPendingContext } = usePendingAskContext();
  const [relatedCard, setRelatedCard] = useState<RelatedMemoriesCard | null>(null);
  const insets = useSafeAreaInsets();
  const keyboardBottomInset = useKeyboardBottomInset();
  const bottomPadding = Platform.OS === 'android' ? 16 + keyboardBottomInset : Math.max(insets.bottom, 16);

  async function handleSave() {
    const saved = await sendNote();
    if (!saved) {
      return;
    }

    if (saved.relatedMemories.length > 0) {
      setRelatedCard({ savedNote: saved });
    } else {
      setRelatedCard(null);
    }
  }

  function handleAskAboutThese() {
    if (!relatedCard) {
      return;
    }

    const relatedMemories = [...relatedCard.savedNote.relatedMemories]
      .sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt))
      .map((memory) => ({
        id: memory.id,
        entryType: memory.entryType,
        content: memory.content,
        occurredAt: memory.occurredAt,
        kind: 'memory' as const,
      }));

    setPendingContext([
      ...relatedMemories,
      {
        id: relatedCard.savedNote.id,
        entryType: relatedCard.savedNote.entryType,
        content: relatedCard.savedNote.content,
        occurredAt: relatedCard.savedNote.createdAt,
        kind: 'new_message',
      },
    ]);
    setRelatedCard(null);
    onAskAboutThese();
  }

  return (
    <KeyboardAwareScreen>
      <View style={styles.topSection}>
        {!recent.visible ? (
          <Pressable style={styles.toggleButton} onPress={() => void recent.show()}>
            <Text style={styles.toggleButtonText}>Show recent memories</Text>
          </Pressable>
        ) : null}

        {recent.visible ? (
          <View style={styles.recentPanel}>
            {recent.loading ? (
              <Text style={styles.mutedText}>Loading memories…</Text>
            ) : recent.error ? (
              <Text style={styles.error}>{recent.error}</Text>
            ) : recent.items.length === 0 ? (
              <Text style={styles.mutedText}>No memories yet</Text>
            ) : (
              <ScrollView
                style={styles.memoryScroll}
                contentContainerStyle={styles.memoryScrollContent}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.paginationFooter}>
                  {recent.hasMore ? (
                    <Pressable
                      style={[styles.loadOlderButton, recent.loadingMore && styles.loadOlderButtonDisabled]}
                      disabled={recent.loadingMore}
                      onPress={() => void recent.loadOlder()}
                    >
                      {recent.loadingMore ? (
                        <ActivityIndicator size="small" color="#3f3f46" />
                      ) : (
                        <Text style={styles.loadOlderButtonText}>Load older memories</Text>
                      )}
                    </Pressable>
                  ) : (
                    <Text style={styles.mutedText}>No more previous message</Text>
                  )}
                </View>
                <View style={styles.memoryList}>
                  {recent.items.map((memory) => (
                    <View key={memory.id} style={styles.memoryRow}>
                      <View style={styles.memoryMeta}>
                        <Text style={styles.memoryDate}>{new Date(memory.occurredAt).toLocaleString()}</Text>
                        <Text style={styles.memoryType}>{memory.entryType}</Text>
                      </View>
                      <Text style={styles.memoryContent}>{memory.content}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
          </View>
        ) : null}

        {relatedCard ? (
          <View style={styles.relatedSection}>
            <View style={styles.savedNoteRow}>
              <View style={styles.memoryMeta}>
                <Text style={styles.savedNoteLabel}>Saved</Text>
                <Text style={styles.memoryDate}>{new Date(relatedCard.savedNote.createdAt).toLocaleString()}</Text>
                <Text style={styles.memoryType}>{relatedCard.savedNote.entryType}</Text>
              </View>
              <Text style={styles.memoryContent}>{relatedCard.savedNote.content}</Text>
            </View>
            <View style={styles.relatedCard} accessibilityLabel="Related memories">
              <View style={styles.relatedHeader}>
                <Text style={styles.relatedTitle}>Related memories</Text>
                <Pressable accessibilityLabel="Dismiss related memories" onPress={() => setRelatedCard(null)}>
                  <Text style={styles.relatedDismiss}>Dismiss</Text>
                </Pressable>
              </View>
              <ScrollView
                style={styles.relatedScroll}
                contentContainerStyle={styles.relatedList}
                keyboardShouldPersistTaps="handled"
              >
                {relatedCard.savedNote.relatedMemories.map((memory) => (
                  <View key={memory.id} style={styles.relatedRow}>
                    <View style={styles.memoryMeta}>
                      <Text style={styles.memoryDate}>{new Date(memory.occurredAt).toLocaleString()}</Text>
                      <Text style={styles.memoryType}>{memory.entryType}</Text>
                    </View>
                    <Text style={styles.memoryContent}>{memory.content}</Text>
                  </View>
                ))}
              </ScrollView>
              <Pressable style={styles.askAboutButton} onPress={handleAskAboutThese}>
                <Text style={styles.askAboutButtonText}>Ask about these</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>

      <View style={[styles.bottomSection, { paddingBottom: bottomPadding }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="What's on your mind?"
          placeholderTextColor="#a1a1aa"
          multiline
          style={styles.input}
        />
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Pressable
            style={[styles.button, (!text.trim() || submitting) && styles.buttonDisabled]}
            disabled={!text.trim() || submitting}
            onPress={() => void handleSave()}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.buttonText}>Save</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAwareScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
  },
  topSection: {
    flex: 1,
    gap: 12,
    minHeight: 0,
  },
  bottomSection: {
    gap: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e4e4e7',
  },
  toggleButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  toggleButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3f3f46',
  },
  recentPanel: {
    flex: 1,
    minHeight: 0,
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    padding: 12,
  },
  memoryScroll: {
    flex: 1,
  },
  memoryScrollContent: {
    gap: 8,
    paddingBottom: 4,
  },
  memoryList: {
    gap: 8,
  },
  memoryRow: {
    borderWidth: 1,
    borderColor: '#f4f4f5',
    backgroundColor: '#fafafa',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  memoryMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  memoryDate: {
    fontSize: 12,
    color: '#71717a',
  },
  memoryType: {
    fontSize: 12,
    color: '#3f3f46',
    backgroundColor: '#e4e4e7',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  memoryContent: {
    fontSize: 14,
    color: '#18181b',
  },
  relatedSection: {
    gap: 8,
  },
  relatedCard: {
    borderWidth: 1,
    borderColor: '#fde68a',
    backgroundColor: '#fffbeb',
    borderRadius: 8,
    padding: 12,
    gap: 8,
    maxHeight: 260,
  },
  relatedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  relatedTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#78350f',
  },
  relatedDismiss: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400e',
    textDecorationLine: 'underline',
  },
  relatedScroll: {
    flexGrow: 0,
  },
  relatedList: {
    gap: 8,
  },
  relatedRow: {
    borderWidth: 1,
    borderColor: '#fef3c7',
    backgroundColor: '#ffffff',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  savedNoteRow: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  savedNoteLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#3f3f46',
  },
  askAboutButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#78350f',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  askAboutButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  paginationFooter: {
    paddingBottom: 4,
  },
  loadOlderButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 32,
    justifyContent: 'center',
  },
  loadOlderButtonDisabled: {
    opacity: 0.5,
  },
  loadOlderButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3f3f46',
  },
  mutedText: {
    fontSize: 14,
    color: '#71717a',
  },
  input: {
    minHeight: 120,
    maxHeight: 160,
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#18181b',
    textAlignVertical: 'top',
  },
  error: {
    color: '#dc2626',
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  button: {
    backgroundColor: '#18181b',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minWidth: 80,
    alignItems: 'center',
  },
  buttonDisabled: {
    backgroundColor: '#d4d4d8',
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
});
