'use client';

import { formatEntryType, usePendingAskContext, type ChatMessage } from '@second-memory/ui';
import { useEffect, useRef } from 'react';

import { InlineBoldText } from '@/components/InlineBoldText';
import { useAskChatState } from '@/components/providers/AskChatProvider';

function AssistantMessageMeta({ message }: { message: ChatMessage }) {
  if (message.role !== 'assistant') {
    return null;
  }

  const citations = message.citations ?? [];

  return (
    <>
      {message.lowConfidenceFlag ? (
        <p className="mt-1 text-xs text-amber-700">Low confidence — answer may be incomplete</p>
      ) : null}
      {citations.length > 0 ? (
        <ul className="mt-2 space-y-1 border-t border-zinc-100 pt-2">
          {citations.map((citation) => (
            <li key={citation.memoryId} className="text-xs text-zinc-500">
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">
                {formatEntryType(citation.entryType)}
              </span>{' '}
              {citation.excerpt}
            </li>
          ))}
        </ul>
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
    text,
    setText,
  } = useAskChatState();
  const { pendingContext, pendingContextIds, clearPendingContext } = usePendingAskContext();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sessionActionsEnabled = hasConversation && !submitting && !saving;
  const isSummaryPhase = phase === 'summary';

  useEffect(() => {
    if (messages.length === 0 && !isSummaryPhase) {
      return;
    }

    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [isSummaryPhase, messages, summaryText]);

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
    <div className="flex h-96 flex-col rounded-lg border border-zinc-200 bg-zinc-50">
      {!isSummaryPhase && pendingContext.length > 0 ? (
        <div className="flex flex-col gap-2 border-b border-amber-200 bg-amber-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-amber-900">Attached memories</p>
            <button
              type="button"
              onClick={clearPendingContext}
              className="text-xs font-medium text-amber-900 underline"
            >
              Cancel
            </button>
          </div>
          <ul className="flex max-h-40 flex-col gap-2 overflow-y-auto">
            {pendingContext.map((memory) => (
              <li
                key={memory.id}
                className={`rounded-md border bg-white px-3 py-2 ${
                  memory.kind === 'new_message' ? 'border-amber-300' : 'border-amber-100'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <time dateTime={memory.occurredAt}>{new Date(memory.occurredAt).toLocaleString()}</time>
                  {memory.kind === 'new_message' ? (
                    <span className="rounded bg-amber-200 px-1.5 py-0.5 font-medium text-amber-900">Your message</span>
                  ) : (
                    <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-zinc-700">
                      {formatEntryType(memory.entryType)}
                    </span>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{memory.content}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && !isSummaryPhase ? (
          <p className="text-center text-sm text-zinc-500">Ask a question about your memories.</p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[80%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${
                  message.role === 'user' ? 'bg-zinc-900 text-white' : 'border border-zinc-200 bg-white text-zinc-900'
                }`}
              >
                {message.role === 'assistant' ? <InlineBoldText text={message.content} /> : message.content}
                <AssistantMessageMeta message={message} />
              </div>
            </div>
          ))
        )}
        {isSummaryPhase && summaryText ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-800">Conversation summary</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-emerald-950">
              <InlineBoldText text={summaryText} />
            </p>
          </div>
        ) : null}
        <div ref={messagesEndRef} />
      </div>
      <div className="flex flex-col gap-2 border-t border-zinc-200 bg-white p-3">
        <div className="flex justify-end gap-2">
          {!isSummaryPhase ? (
            <button
              type="button"
              onClick={() => void saveSession()}
              disabled={!sessionActionsEnabled}
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Summarize & Close'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void closeSession()}
            disabled={isSummaryPhase ? false : !sessionActionsEnabled}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Discard
          </button>
        </div>
        {!isSummaryPhase ? (
          <>
            <div className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Type a message…"
                disabled={submitting || saving}
                className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!text.trim() || submitting || saving}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
              >
                {submitting ? 'Sending…' : 'Send'}
              </button>
            </div>
          </>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
