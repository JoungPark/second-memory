'use client';

import { useOAuthGrants } from '@second-memory/ui';

import { describeOAuthScope } from '@/components/oauth/scopeDescriptions';

function formatConnectedDate(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return createdAt;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function ConnectedApps() {
  const { grants, loading, error, revokingId, refresh, revokeGrant } = useOAuthGrants();

  if (loading && grants.length === 0 && !error) {
    return <p className="text-sm text-zinc-600">Loading connected apps…</p>;
  }

  if (error && grants.length === 0) {
    return (
      <div className="flex flex-col gap-2 text-sm text-zinc-600">
        <p role="alert">{error}</p>
        <button type="button" onClick={() => void refresh()} className="self-start font-medium underline">
          Retry
        </button>
      </div>
    );
  }

  if (grants.length === 0) {
    return (
      <p className="text-sm text-zinc-600">
        No connected apps yet. Apps you approve through Second Memory will appear here.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {grants.map((grant) => (
          <li key={grant.grantId} className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-zinc-900">{grant.clientName}</p>
              <button
                type="button"
                onClick={() => void revokeGrant(grant.grantId)}
                disabled={revokingId === grant.grantId}
                aria-label={`Revoke ${grant.clientName}`}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {revokingId === grant.grantId ? 'Revoking…' : 'Revoke'}
              </button>
            </div>
            <p className="text-sm text-zinc-600">
              {grant.scopes.map((scope) => describeOAuthScope(scope).label).join(', ')}
            </p>
            <p className="text-xs text-zinc-500">
              Connected <time dateTime={grant.createdAt}>{formatConnectedDate(grant.createdAt)}</time>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
