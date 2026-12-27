'use client';

import Link from 'next/link';
import type { ConnectionSummary, GmailSyncResponse } from '@second-memory/client-sdk';
import { connectionsForIntegration, formatGmailSyncNotice, useConnections, useCredits } from '@second-memory/ui';
import { useState } from 'react';
import { CalendarSection } from './CalendarSection';
import { connectionStatusClassName, connectionStatusLabel, noticeClassName, resultNotice } from './notices';

type IntegrationsScreenProps = {
  result: string | null;
  integration?: 'gmail' | 'calendar' | null;
};

function ConnectionCard({
  connection,
  starting,
  syncing,
  busy,
  disconnecting,
  onReconnect,
  onDisconnect,
  onSync,
}: {
  connection: ConnectionSummary;
  starting: boolean;
  syncing: boolean;
  busy: boolean;
  disconnecting: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
  onSync: () => void;
}) {
  const active = connection.status === 'active';
  const needsReconnect = connection.status === 'needs_reauth' || connection.status === 'revoked';
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-zinc-900">{connection.email}</p>
        <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${connectionStatusClassName(connection.status)}`}>
          {connectionStatusLabel(connection.status)}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {active ? (
          <button
            type="button"
            onClick={onSync}
            disabled={busy}
            className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
          >
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        ) : null}
        {needsReconnect ? (
          <button
            type="button"
            onClick={onReconnect}
            disabled={busy}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {starting ? 'Redirecting…' : 'Reconnect'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDisconnect}
          disabled={busy}
          aria-label={`Disconnect Google account ${connection.email}. This stops Gmail and Calendar for this account.`}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {disconnecting ? 'Disconnecting…' : 'Disconnect'}
        </button>
      </div>
    </li>
  );
}

function SyncMemories({ sync }: { sync: GmailSyncResponse }) {
  if (sync.captured.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-zinc-900">New memories</h2>
      <ul className="flex flex-col gap-2">
        {sync.captured.map((memory) => (
          <li key={memory.memoryId} className="rounded-lg border border-zinc-200 bg-white px-3 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <time dateTime={memory.occurredAt}>{new Date(memory.occurredAt).toLocaleString()}</time>
            </div>
            <p className="mt-1 text-sm font-medium text-zinc-900">
              {memory.subject || memory.sender || 'Email memory'}
            </p>
            {memory.subject && memory.sender ? <p className="text-xs text-zinc-500">{memory.sender}</p> : null}
            <p className="mt-1 text-sm text-zinc-700">{memory.preview}</p>
            <a
              href={memory.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block text-xs font-medium text-zinc-700 underline"
            >
              Open in Gmail
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function IntegrationsScreen({ result, integration = null }: IntegrationsScreenProps) {
  const {
    connections,
    loading,
    error,
    starting,
    disconnectingId,
    syncingId,
    syncError,
    refresh,
    startConnection,
    disconnectConnection,
    markNeedsReauth,
    syncConnection,
  } = useConnections();
  const { refresh: refreshCredits } = useCredits();
  const [lastSync, setLastSync] = useState<GmailSyncResponse | null>(null);
  const busy = starting || syncingId !== null || disconnectingId !== null;
  const gmailConnections = connectionsForIntegration(connections, 'gmail');
  const calendarConnections = connectionsForIntegration(connections, 'calendar');

  const notice = syncError
    ? { message: syncError, tone: 'error' as const }
    : lastSync
      ? formatGmailSyncNotice(lastSync)
      : result
        ? resultNotice(result, integration)
        : null;

  async function handleSync(connectionId: string) {
    setLastSync(null);
    const response = await syncConnection(connectionId);
    refreshCredits();
    if (response) setLastSync(response);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link href="/" className="self-start text-sm font-semibold text-zinc-600 transition hover:text-zinc-900">
          ← Back
        </Link>
        <h1 className="text-xl font-semibold text-zinc-900">Integrations</h1>
        <p className="text-sm text-zinc-500">
          Connect an account to capture selected information as memories. Each Google account is one connection:
          disconnecting it stops Gmail and Calendar for that account and keeps existing memories.
        </p>
      </div>

      {notice ? (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-sm ${noticeClassName(notice.tone)}`}
        >
          {notice.message}
        </p>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Gmail</h2>
            <p className="text-xs text-zinc-500">
              Link one or more Google accounts. Apply the <strong>second-memory</strong> label to emails you want
              captured.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void startConnection(undefined, 'gmail')}
            disabled={busy}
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
          ) : gmailConnections.length === 0 ? (
            error ? null : (
              <p className="text-sm text-zinc-500">No Gmail account connected yet.</p>
            )
          ) : (
            <ul className="flex flex-col gap-2">
              {gmailConnections.map((connection) => (
                <ConnectionCard
                  key={connection.id}
                  connection={connection}
                  starting={starting}
                  syncing={syncingId === connection.id}
                  busy={busy}
                  disconnecting={disconnectingId === connection.id}
                  onReconnect={() => void startConnection(connection.id, 'gmail')}
                  onDisconnect={() => void disconnectConnection(connection.id)}
                  onSync={() => void handleSync(connection.id)}
                />
              ))}
            </ul>
          )}
        </div>
      </section>

      {lastSync ? <SyncMemories sync={lastSync} /> : null}

      <CalendarSection
        connections={calendarConnections}
        loading={loading}
        loadError={error}
        starting={starting}
        disconnectingId={disconnectingId}
        globalBusy={busy}
        onConnect={() => void startConnection(undefined, 'calendar')}
        onReconnect={(connectionId) => void startConnection(connectionId, 'calendar')}
        onDisconnect={(connectionId) => void disconnectConnection(connectionId)}
        onRetry={() => void refresh()}
        onNeedsReauth={markNeedsReauth}
      />
    </div>
  );
}
