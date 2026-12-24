import { formatEntryType, useMemorySearch } from '@second-memory/ui';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { useKeyboardBottomInset } from '@/lib/useKeyboardBottomInset';

export function SearchScreen() {
  const { query, setQuery, results, loading, error, searchedQuery, search } = useMemorySearch();
  const insets = useSafeAreaInsets();
  const keyboardBottomInset = useKeyboardBottomInset();
  const bottomPadding = Platform.OS === 'android' ? 16 + keyboardBottomInset : Math.max(insets.bottom, 16);

  return (
    <KeyboardAwareScreen>
      <View style={styles.container}>
        <View style={styles.searchRow}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your memories…"
            placeholderTextColor="#a1a1aa"
            accessibilityLabel="Search memories"
            style={styles.input}
            editable={!loading}
            onSubmitEditing={() => void search()}
            returnKeyType="search"
          />
          <Pressable
            style={[styles.searchButton, (!query.trim() || loading) && styles.searchButtonDisabled]}
            disabled={!query.trim() || loading}
            onPress={() => void search()}
          >
            <Text style={styles.searchButtonText}>{loading ? 'Searching…' : 'Search'}</Text>
          </Pressable>
        </View>

        {error ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        ) : null}

        {loading ? (
          <View style={[styles.stateBox, styles.centerContent]}>
            <ActivityIndicator size="small" color="#3f3f46" />
            <Text style={styles.stateText}>Searching memories…</Text>
          </View>
        ) : error ? null : !searchedQuery ? (
          <View style={[styles.stateBox, styles.centerContent]}>
            <Text style={styles.stateText}>Search your memories by meaning.</Text>
          </View>
        ) : results.length === 0 ? (
          <View style={styles.noResultsBox}>
            <Text style={styles.noResultsTitle}>No memories matched “{searchedQuery}”.</Text>
            <Text style={styles.stateText}>Try different words or clear the search.</Text>
          </View>
        ) : (
          <FlatList
            data={results}
            keyExtractor={(item) => item.id}
            style={styles.resultsList}
            contentContainerStyle={[styles.resultsContent, { paddingBottom: bottomPadding }]}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <View style={styles.resultRow}>
                <View style={styles.memoryMeta}>
                  <Text style={styles.memoryDate}>{new Date(item.occurredAt).toLocaleString()}</Text>
                  <Text style={styles.memoryType}>{formatEntryType(item.entryType)}</Text>
                  <Text style={styles.matchScore}>Score {item.score.toFixed(2)}</Text>
                </View>
                <Text style={styles.memoryContent}>{item.content}</Text>
              </View>
            )}
          />
        )}
      </View>
    </KeyboardAwareScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    gap: 12,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#18181b',
  },
  searchButton: {
    backgroundColor: '#18181b',
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 72,
  },
  searchButtonDisabled: {
    backgroundColor: '#d4d4d8',
  },
  searchButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 14,
    color: '#dc2626',
  },
  stateBox: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    padding: 24,
    gap: 8,
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateText: {
    fontSize: 14,
    color: '#71717a',
    textAlign: 'center',
  },
  noResultsBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#d4d4d8',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    padding: 24,
    gap: 6,
    alignItems: 'center',
  },
  noResultsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
    textAlign: 'center',
  },
  resultsList: {
    flex: 1,
  },
  resultsContent: {
    gap: 8,
  },
  resultRow: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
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
  matchScore: {
    marginLeft: 'auto',
    fontSize: 12,
    fontWeight: '600',
    color: '#52525b',
  },
  memoryContent: {
    fontSize: 14,
    color: '#18181b',
  },
});
