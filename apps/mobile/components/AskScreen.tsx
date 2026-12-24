import { formatEntryType, useAskChat, usePendingAskContext, type ChatMessage } from '@second-memory/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InlineBoldText } from '@/components/InlineBoldText';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { useKeyboardBottomInset } from '@/lib/useKeyboardBottomInset';

function AssistantMessageMeta({ message }: { message: ChatMessage }) {
  if (message.role !== 'assistant') {
    return null;
  }

  const citations = message.citations ?? [];

  return (
    <>
      {message.lowConfidenceFlag ? (
        <Text style={styles.lowConfidenceText}>Low confidence — answer may be incomplete</Text>
      ) : null}
      {citations.length > 0 ? (
        <View style={styles.citationsContainer}>
          {citations.map((citation) => (
            <Text key={citation.memoryId} style={styles.citationText}>
              <Text style={styles.citationLabel}>{formatEntryType(citation.entryType)}</Text> {citation.excerpt}
            </Text>
          ))}
        </View>
      ) : null}
    </>
  );
}

export function AskScreen() {
  const {
    messages,
    sendMessage,
    saveSession,
    closeSession,
    submitting,
    saving,
    error,
    hasConversation,
    phase,
    summaryText,
  } = useAskChat();
  const [text, setText] = useState('');
  const { pendingContext, pendingContextIds, clearPendingContext } = usePendingAskContext();
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const inputRef = useRef<TextInput>(null);
  const insets = useSafeAreaInsets();
  const keyboardBottomInset = useKeyboardBottomInset();
  const bottomPadding = Platform.OS === 'android' ? 16 + keyboardBottomInset : Math.max(insets.bottom, 16);
  const sessionActionsEnabled = hasConversation && !submitting && !saving;
  const isSummaryPhase = phase === 'summary';

  const scrollToLatest = useCallback(
    (animated = true) => {
      if (messages.length === 0 && !isSummaryPhase) {
        return;
      }

      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated });
      });
    },
    [isSummaryPhase, messages.length],
  );

  useEffect(() => {
    scrollToLatest();
  }, [messages, scrollToLatest, summaryText]);

  useEffect(() => {
    if (pendingContextIds.length > 0) {
      inputRef.current?.focus();
    }
  }, [pendingContextIds.length]);

  async function handleSend() {
    const trimmed = text.trim();
    if (!trimmed || submitting || saving || isSummaryPhase) {
      return;
    }

    setText('');
    const result = await sendMessage(
      trimmed,
      pendingContextIds.length > 0 ? { memoryIds: pendingContextIds } : undefined,
    );
    if (result === 'sent') {
      clearPendingContext();
    } else if (result === 'insufficient_credits') {
      setText(text);
    }
  }

  return (
    <KeyboardAwareScreen>
      <View style={styles.messagesSection}>
        {!isSummaryPhase && pendingContext.length > 0 ? (
          <View style={styles.attachedContext}>
            <View style={styles.attachedContextHeader}>
              <Text style={styles.attachedContextTitle}>Attached memories</Text>
              <Pressable onPress={clearPendingContext}>
                <Text style={styles.attachedContextCancel}>Cancel</Text>
              </Pressable>
            </View>
            <ScrollView style={styles.attachedContextScroll} keyboardShouldPersistTaps="handled">
              {pendingContext.map((memory) => (
                <View
                  key={memory.id}
                  style={[
                    styles.attachedContextRow,
                    memory.kind === 'new_message' && styles.attachedContextNewMessageRow,
                  ]}
                >
                  <View style={styles.memoryMeta}>
                    <Text style={styles.memoryDate}>{new Date(memory.occurredAt).toLocaleString()}</Text>
                    <Text
                      style={memory.kind === 'new_message' ? styles.attachedContextNewMessageLabel : styles.memoryType}
                    >
                      {memory.kind === 'new_message' ? 'Your message' : formatEntryType(memory.entryType)}
                    </Text>
                  </View>
                  <Text style={styles.memoryContent}>{memory.content}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          style={styles.messagesScroll}
          contentContainerStyle={
            messages.length === 0 && !isSummaryPhase ? styles.messagesEmpty : styles.messagesContent
          }
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scrollToLatest(false)}
          onLayout={() => scrollToLatest(false)}
          ListEmptyComponent={
            !isSummaryPhase ? <Text style={styles.emptyText}>Ask a question about your memories.</Text> : null
          }
          ListFooterComponent={
            isSummaryPhase && summaryText ? (
              <View style={styles.summaryCard}>
                <Text style={styles.summaryLabel}>Conversation summary</Text>
                <Text style={styles.summaryText}>
                  <InlineBoldText text={summaryText} />
                </Text>
              </View>
            ) : null
          }
          renderItem={({ item }) => (
            <View
              style={[styles.messageRow, item.role === 'user' ? styles.messageRowUser : styles.messageRowAssistant]}
            >
              <View style={[styles.bubble, item.role === 'user' ? styles.bubbleUser : styles.bubbleAssistant]}>
                <Text
                  style={[styles.bubbleText, item.role === 'user' ? styles.bubbleTextUser : styles.bubbleTextAssistant]}
                >
                  {item.role === 'assistant' ? <InlineBoldText text={item.content} /> : item.content}
                </Text>
                <AssistantMessageMeta message={item} />
              </View>
            </View>
          )}
        />
      </View>

      <View style={[styles.bottomSection, { paddingBottom: bottomPadding }]}>
        <View style={styles.actionRow}>
          {!isSummaryPhase ? (
            <Pressable
              style={[styles.actionButton, !sessionActionsEnabled && styles.actionButtonDisabled]}
              disabled={!sessionActionsEnabled}
              onPress={() => void saveSession()}
            >
              <Text style={styles.actionButtonText}>{saving ? 'Saving…' : 'Summarize & Close'}</Text>
            </Pressable>
          ) : null}
          <Pressable
            style={[styles.actionButton, !isSummaryPhase && !sessionActionsEnabled && styles.actionButtonDisabled]}
            disabled={isSummaryPhase ? false : !sessionActionsEnabled}
            onPress={() => void closeSession()}
          >
            <Text style={styles.actionButtonText}>Discard</Text>
          </Pressable>
        </View>
        {!isSummaryPhase ? (
          <>
            <View style={styles.inputRow}>
              <TextInput
                ref={inputRef}
                value={text}
                onChangeText={setText}
                placeholder="Type a message…"
                placeholderTextColor="#a1a1aa"
                style={styles.input}
                editable={!submitting && !saving}
                onSubmitEditing={() => void handleSend()}
                returnKeyType="send"
              />
              <Pressable
                style={[styles.sendButton, (!text.trim() || submitting || saving) && styles.sendButtonDisabled]}
                disabled={!text.trim() || submitting || saving}
                onPress={() => void handleSend()}
              >
                <Text style={styles.sendButtonText}>{submitting ? 'Sending…' : 'Send'}</Text>
              </Pressable>
            </View>
          </>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        ) : null}
      </View>
    </KeyboardAwareScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
  },
  messagesSection: {
    flex: 1,
    minHeight: 0,
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    overflow: 'hidden',
  },
  messagesScroll: {
    flex: 1,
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
  messagesContent: {
    padding: 12,
    gap: 12,
  },
  messagesEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 12,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 14,
    color: '#71717a',
  },
  messageRow: {
    flexDirection: 'row',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowAssistant: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleUser: {
    backgroundColor: '#18181b',
  },
  bubbleAssistant: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e4e4e7',
  },
  bubbleText: {
    fontSize: 14,
  },
  bubbleTextUser: {
    color: '#ffffff',
  },
  bubbleTextAssistant: {
    color: '#18181b',
  },
  lowConfidenceText: {
    marginTop: 4,
    fontSize: 12,
    color: '#b45309',
  },
  citationsContainer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f4f4f5',
    gap: 4,
  },
  citationText: {
    fontSize: 12,
    color: '#71717a',
  },
  citationLabel: {
    backgroundColor: '#f4f4f5',
    color: '#52525b',
    overflow: 'hidden',
  },
  summaryCard: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 8,
    backgroundColor: '#ecfdf5',
    padding: 12,
    gap: 8,
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#065f46',
    textTransform: 'uppercase',
  },
  summaryText: {
    fontSize: 14,
    color: '#064e3b',
  },
  bottomSection: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e4e4e7',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  actionButton: {
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#ffffff',
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  actionButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  attachedContext: {
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#fde68a',
    backgroundColor: '#fffbeb',
    padding: 12,
    maxHeight: 200,
  },
  attachedContextHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  attachedContextTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#78350f',
    textTransform: 'uppercase',
  },
  attachedContextCancel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400e',
    textDecorationLine: 'underline',
  },
  attachedContextScroll: {
    flexGrow: 0,
  },
  attachedContextRow: {
    borderWidth: 1,
    borderColor: '#fef3c7',
    backgroundColor: '#ffffff',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
    marginBottom: 8,
  },
  attachedContextNewMessageRow: {
    borderColor: '#fcd34d',
  },
  attachedContextNewMessageLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#78350f',
    backgroundColor: '#fde68a',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  inputRow: {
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
  sendButton: {
    backgroundColor: '#18181b',
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: '#d4d4d8',
  },
  sendButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 14,
    color: '#dc2626',
  },
});
