'use client';

import { type CapturedNote, useNoteCapture, usePendingAskContext } from '@second-memory/ui';
import { useState } from 'react';

type RelatedMemoriesCard = {
  savedNote: CapturedNote;
};

export function SelfTalkScreen({ onAskAboutThese }: { onAskAboutThese: () => void }) {
  const { recent, text, setText, submitting, error, sendNote } = useNoteCapture();
  const { setPendingContext } = usePendingAskContext();
  const [relatedCard, setRelatedCard] = useState<RelatedMemoriesCard | null>(null);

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
    <div className="flex flex-col gap-3">
      {!recent.visible ? (
        <button
          type="button"
          onClick={() => void recent.show()}
          className="self-start rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
        >
          Show recent memories
        </button>
      ) : null}

      {recent.visible ? (
        <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3">
          {recent.loading ? (
            <p className="text-sm text-zinc-500">Loading memories…</p>
          ) : recent.error ? (
            <p className="text-sm text-red-600">{recent.error}</p>
          ) : recent.items.length === 0 ? (
            <p className="text-sm text-zinc-500">No memories yet</p>
          ) : (
            <>
              <div className="pb-1">
                {recent.hasMore ? (
                  <button
                    type="button"
                    onClick={() => void recent.loadOlder()}
                    disabled={recent.loadingMore}
                    className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {recent.loadingMore ? 'Loading…' : 'Load older memories'}
                  </button>
                ) : (
                  <p className="text-sm text-zinc-500">No more previous message</p>
                )}
              </div>
              <ul className="flex flex-col gap-2">
                {recent.items.map((memory) => (
                  <li key={memory.id} className="rounded-md border border-zinc-100 bg-zinc-50 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      <time dateTime={memory.occurredAt}>{new Date(memory.occurredAt).toLocaleString()}</time>
                      <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-zinc-700">{memory.entryType}</span>
                    </div>
                    <p className="mt-1 text-sm text-zinc-900">{memory.content}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {relatedCard ? (
        <div className="flex flex-col gap-2">
          <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span className="font-medium text-zinc-700">Saved</span>
              <time dateTime={relatedCard.savedNote.createdAt}>
                {new Date(relatedCard.savedNote.createdAt).toLocaleString()}
              </time>
              <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-zinc-700">{relatedCard.savedNote.entryType}</span>
            </div>
            <p className="mt-1 text-sm text-zinc-900">{relatedCard.savedNote.content}</p>
          </div>
          <div
            role="region"
            aria-label="Related memories"
            className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium text-amber-900">Related memories</p>
              <button
                type="button"
                onClick={() => setRelatedCard(null)}
                aria-label="Dismiss related memories"
                className="text-xs font-medium text-amber-800 underline"
              >
                Dismiss
              </button>
            </div>
            <ul className="flex flex-col gap-2">
              {relatedCard.savedNote.relatedMemories.map((memory) => (
                <li key={memory.id} className="rounded-md border border-amber-100 bg-white px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <time dateTime={memory.occurredAt}>{new Date(memory.occurredAt).toLocaleString()}</time>
                    <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-zinc-700">{memory.entryType}</span>
                  </div>
                  <p className="mt-1 text-sm text-zinc-900">{memory.content}</p>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={handleAskAboutThese}
              className="self-start rounded-lg bg-amber-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-amber-800"
            >
              Ask about these
            </button>
          </div>
        </div>
      ) : null}

      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="What's on your mind?"
        rows={4}
        className="w-full resize-none rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
      />
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!text.trim() || submitting}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
        >
          {submitting ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}
