'use client';

import { formatEntryType, useRecentMemories } from '@second-memory/ui';
import { useEffect } from 'react';

export function RecentScreen({ active }: { active: boolean }) {
  const { items, loading, loadingMore, error, hasMore, refresh, loadOlder } = useRecentMemories();

  useEffect(() => {
    if (active) {
      void refresh();
    }
  }, [active, refresh]);

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-zinc-900">Recent memories</h2>
      <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3">
        {loading ? (
          <p className="text-sm text-zinc-500">Loading memories…</p>
        ) : error ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-zinc-500">No memories yet</p>
        ) : (
          <>
            <div className="pb-1">
              {hasMore ? (
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingMore}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loadingMore ? 'Loading…' : 'Load older memories'}
                </button>
              ) : (
                <p className="text-sm text-zinc-500">No more previous message</p>
              )}
            </div>
            <ul className="flex flex-col gap-2">
              {items.map((memory) => (
                <li key={memory.id} className="rounded-md border border-zinc-100 bg-zinc-50 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <time dateTime={memory.occurredAt}>{new Date(memory.occurredAt).toLocaleString()}</time>
                    <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-zinc-700">
                      {formatEntryType(memory.entryType)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-zinc-900">{memory.content}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
