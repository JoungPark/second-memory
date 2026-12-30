'use client';

import { useOAuthConsent } from '@second-memory/ui';

import { describeOAuthScope } from './scopeDescriptions';

export function ConsentPrompt({ requestId }: { requestId: string }) {
  const { details, loading, error, submitting, decide, retry } = useOAuthConsent(requestId);

  if (loading && !details) {
    return <p className="text-sm text-zinc-600">Loading authorization request…</p>;
  }

  if (!details) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold text-zinc-900">Authorization request unavailable</h1>
        <p role="alert" className="text-sm text-zinc-600">
          {error ?? 'Failed to load authorization request'}
        </p>
        <div>
          <button
            type="button"
            onClick={() => void retry()}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900">{details.clientName} wants to access Second Memory</h1>
        <p className="mt-1 text-sm text-zinc-600">
          After you choose, you will return to <span className="font-medium text-zinc-900">{details.redirectHost}</span>
          .
        </p>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-zinc-900">This app is requesting</h2>
        <ul className="mt-2 flex flex-col gap-2">
          {details.scopes.map((scope) => {
            const { label, description } = describeOAuthScope(scope);
            return (
              <li key={scope} className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                <p className="text-sm font-medium text-zinc-900">{label}</p>
                <p className="text-sm text-zinc-600">{description}</p>
              </li>
            );
          })}
        </ul>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void decide(true)}
          disabled={submitting}
          className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
        >
          {submitting ? 'Submitting…' : 'Allow'}
        </button>
        <button
          type="button"
          onClick={() => void decide(false)}
          disabled={submitting}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Deny
        </button>
      </div>
    </div>
  );
}
