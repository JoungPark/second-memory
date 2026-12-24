import { formatEntryType, useRecentMemories } from '@second-memory/ui';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export function RecentScreen({ active }: { active: boolean }) {
  const { items, loading, loadingMore, error, hasMore, refresh, loadOlder } = useRecentMemories();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (active) {
      void refresh();
    }
  }, [active, refresh]);

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Recent memories</Text>
      <View style={styles.recentPanel}>
        {loading ? (
          <Text style={styles.mutedText}>Loading memories…</Text>
        ) : error ? (
          <Text style={styles.error}>{error}</Text>
        ) : items.length === 0 ? (
          <Text style={styles.mutedText}>No memories yet</Text>
        ) : (
          <ScrollView
            style={styles.memoryScroll}
            contentContainerStyle={[styles.memoryScrollContent, { paddingBottom: Math.max(insets.bottom, 16) }]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.paginationFooter}>
              {hasMore ? (
                <Pressable
                  style={[styles.loadOlderButton, loadingMore && styles.loadOlderButtonDisabled]}
                  disabled={loadingMore}
                  onPress={() => void loadOlder()}
                >
                  {loadingMore ? (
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
              {items.map((memory) => (
                <View key={memory.id} style={styles.memoryRow}>
                  <View style={styles.memoryMeta}>
                    <Text style={styles.memoryDate}>{new Date(memory.occurredAt).toLocaleString()}</Text>
                    <Text style={styles.memoryType}>{formatEntryType(memory.entryType)}</Text>
                  </View>
                  <Text style={styles.memoryContent}>{memory.content}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    gap: 12,
  },
  heading: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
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
  error: {
    color: '#dc2626',
    fontSize: 13,
  },
});
