'use client';

import Link from 'next/link';
import type { ConnectionStatus, ConnectionSummary } from '@second-memory/client-sdk';
import { useConnections } from '@second-memory/ui';

type IntegrationsScreenProps = {
  result: string | null;
};

type ResultNotice = {
  message: string;
  tone: 'success' | 'error';
};

const RESULT_COPY: Record<string, ResultNotice> = {
  connected: { message: 'Gmail connected.', tone: 'success' },
  reconnected: { message: 'Gmail reconnected.', tone: 'success' },
  denied: { message: 'Google access was denied. Gmail was not connected.', tone: 'error' },
  missing_scope: {
    message: 'Gmail read permission was not granted. Allow Gmail access to connect your account.',
    tone: 'error',
  },
  missing_refresh_token: {
    message: 'Google did not return offline access. Try connecting again.',
    tone: 'error',
  },
  invalid_state: {
    message: 'The connection request expired or was already used. Start again.',
    tone: 'error',
  },
  error: { message: 'Could not connect Gmail. Try again.', tone: 'error' },
};

function resultNotice(result: string): ResultNotice {
  return RESULT_COPY[result] ?? { message: 'Could not connect Gmail. Try again.', tone: 'error' };
}

function statusLabel(status: ConnectionStatus): string {
  switch (status) {
    case 'active':
      return 'Connected';
    case 'needs_reauth':
      return 'Reconnect needed';
    case 'revoked':
      return 'Revoked';
    default:
      return 'Unknown';
  }
}

function statusClassName(status: ConnectionStatus): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-100 text-emerald-800';
    case 'needs_reauth':
      return 'bg-amber-100 text-amber-800';
    case 'revoked':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-zinc-100 text-zinc-700';
  }
}

function ConnectionCard({
  connection,
  starting,
  disconnecting,
  onReconnect,
  onDisconnect,
}: {
  connection: ConnectionSummary;
  starting: boolean;
  disconnecting: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
}) {
  const needsReconnect = connection.status === 'needs_reauth' || connection.status === 'revoked';
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-zinc-900">{connection.email}</p>
        <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${statusClassName(connection.status)}`}>
          {statusLabel(connection.status)}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {needsReconnect ? (
          <button
            type="button"
            onClick={onReconnect}
            disabled={starting || disconnecting}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {starting ? 'Redirecting…' : 'Reconnect'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDisconnect}
          disabled={starting || disconnecting}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {disconnecting ? 'Disconnecting…' : 'Disconnect'}
        </button>
      </div>
    </li>
  );
}

export function IntegrationsScreen({ result }: IntegrationsScreenProps) {
  const { connections, loading, error, starting, disconnectingId, refresh, startConnection, disconnectConnection } =
    useConnections();
  const notice = result ? resultNotice(result) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link href="/" className="self-start text-sm font-semibold text-zinc-600 transition hover:text-zinc-900">
          ← Back
        </Link>
        <h1 className="text-xl font-semibold text-zinc-900">Integrations</h1>
        <p className="text-sm text-zinc-500">
          Connect an account to capture selected information as memories. Remove access any time.
        </p>
      </div>

      {notice ? (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-sm ${
            notice.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.message}
        </p>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Gmail</h2>
            <p className="text-xs text-zinc-500">Link one or more Google accounts.</p>
          </div>
          <button
            type="button"
            onClick={() => void startConnection()}
            disabled={starting}
            className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
          >
            {starting ? 'Redirecting…' : 'Connect Gmail'}
          </button>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-3">
          {error ? (
            <div className="flex flex-col gap-1">
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
              <button
                type="button"
                onClick={() => void refresh()}
                className="self-start text-sm font-medium text-zinc-700 underline"
              >
                Retry
              </button>
            </div>
          ) : null}
          {loading ? (
            <p className="text-sm text-zinc-500">Loading connections…</p>
          ) : connections.length === 0 ? (
            error ? null : (
              <p className="text-sm text-zinc-500">No Gmail account connected yet.</p>
            )
          ) : (
            <ul className="flex flex-col gap-2">
              {connections.map((connection) => (
                <ConnectionCard
                  key={connection.id}
                  connection={connection}
                  starting={starting}
                  disconnecting={disconnectingId === connection.id}
                  onReconnect={() => void startConnection(connection.id)}
                  onDisconnect={() => void disconnectConnection(connection.id)}
                />
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
