'use client';

import { formatEntryType } from '@second-memory/ui';
import type { FormEvent } from 'react';

import { useMemorySearchState } from '@/components/providers/MemorySearchProvider';

export function SearchScreen() {
  const { query, setQuery, results, loading, error, searchedQuery, search } = useMemorySearchState();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search();
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your memories…"
          aria-label="Search memories"
          disabled={loading}
          className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!query.trim() || loading}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
        >
          {loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-6">
          <p className="text-center text-sm text-zinc-500">Searching memories…</p>
        </div>
      ) : error ? null : !searchedQuery ? (
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-6">
          <p className="text-center text-sm text-zinc-500">Search your memories by meaning.</p>
        </div>
      ) : results.length === 0 ? (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center"
        >
          <p className="text-sm font-medium text-zinc-900">No memories matched “{searchedQuery}”.</p>
          <p className="text-sm text-zinc-500">Try different words or clear the search.</p>
        </div>
      ) : (
        <section aria-label="Search results">
          <ul className="flex flex-col gap-2">
            {results.map((memory) => (
              <li key={memory.id} className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <time dateTime={memory.occurredAt}>{new Date(memory.occurredAt).toLocaleString()}</time>
                  <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-zinc-700">
                    {formatEntryType(memory.entryType)}
                  </span>
                  <span className="ml-auto font-medium text-zinc-600">Score {memory.score.toFixed(2)}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">{memory.content}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
