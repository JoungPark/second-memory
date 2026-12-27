'use client';

import type {
  CalendarSyncCalendarResult,
  CalendarSyncResponse,
  ConnectionSummary,
  SelectableCalendar,
} from '@second-memory/client-sdk';
import { formatCalendarSyncNotice, useCalendarConnection } from '@second-memory/ui';
import { useState } from 'react';
import { connectionStatusClassName, connectionStatusLabel, noticeClassName } from './notices';

type CalendarSectionProps = {
  connections: ConnectionSummary[];
  loading: boolean;
  loadError: string | null;
  starting: boolean;
  disconnectingId: string | null;
  globalBusy: boolean;
  onConnect: () => void;
  onReconnect: (connectionId: string) => void;
  onDisconnect: (connectionId: string) => void;
  onRetry: () => void;
  onNeedsReauth: (connectionId: string) => void;
};

function calendarStatusLabel(status: CalendarSyncCalendarResult['status']): string {
  switch (status) {
    case 'completed':
      return 'Completed';
    case 'remaining':
      return 'More work remaining';
    case 'failed':
      return 'Failed';
  }
}

function CalendarPicker({
  calendars,
  selectedIds,
  loading,
  saving,
  onToggle,
  onSave,
  onClose,
}: {
  calendars: SelectableCalendar[];
  selectedIds: ReadonlySet<string>;
  loading: boolean;
  saving: boolean;
  onToggle: (calendarId: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-3">
      {loading ? (
        <p className="text-sm text-zinc-500">Loading calendars…</p>
      ) : (
        <>
          <p className="text-xs text-zinc-500">Only calendars you own are listed. Shared calendars are not imported.</p>
          {calendars.length === 0 ? (
            <p className="text-sm text-zinc-500">No calendars with owner access were found.</p>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Choose calendars</legend>
              {calendars.map((calendar) => (
                <label key={calendar.id} className="flex items-center gap-2 text-sm text-zinc-800">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(calendar.id)}
                    disabled={saving}
                    onChange={() => onToggle(calendar.id)}
                  />
                  <span>{calendar.summary}</span>
                  {calendar.primary ? (
                    <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-xs font-medium text-zinc-700">Primary</span>
                  ) : null}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={saving || loading}
              className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
            >
              {saving ? 'Saving…' : 'Save selection'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function CalendarSyncResults({ sync }: { sync: CalendarSyncResponse }) {
  if (sync.calendars.length === 0) return null;
  return (
    <section aria-label="Calendar sync results" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-zinc-900">Sync results</h3>
      <ul className="flex flex-col gap-2">
        {sync.calendars.map((calendar) => (
          <li key={calendar.calendarId} className="rounded-lg border border-zinc-200 bg-white px-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-zinc-900">{calendar.summary || calendar.calendarId}</p>
              <span className="text-xs font-medium text-zinc-500">{calendarStatusLabel(calendar.status)}</span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Created {calendar.created} · Updated {calendar.updated} · Removed {calendar.removed} · Unchanged{' '}
              {calendar.unchanged} · Remaining {calendar.remaining}
            </p>
            {calendar.captured.length > 0 ? (
              <div className="mt-2 flex flex-col gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">New memories</h4>
                <ul className="flex flex-col gap-2">
                  {calendar.captured.map((memory) => (
                    <li key={memory.memoryId} className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                      <time dateTime={memory.startAt} className="text-xs text-zinc-500">
                        {new Date(memory.startAt).toLocaleString()}
                      </time>
                      <p className="mt-1 text-sm font-medium text-zinc-900">{memory.title}</p>
                      <p className="mt-1 text-sm text-zinc-700">{memory.preview}</p>
                      {memory.sourceUrl ? (
                        <a
                          href={memory.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-block text-xs font-medium text-zinc-700 underline"
                        >
                          Open in Google Calendar
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CalendarConnectionCard({
  connection,
  starting,
  globalBusy,
  disconnecting,
  onReconnect,
  onDisconnect,
  onNeedsReauth,
}: {
  connection: ConnectionSummary;
  starting: boolean;
  globalBusy: boolean;
  disconnecting: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
  onNeedsReauth: (connectionId: string) => void;
}) {
  const calendar = useCalendarConnection(connection.id, onNeedsReauth);
  const [lastSync, setLastSync] = useState<CalendarSyncResponse | null>(null);
  const active = connection.status === 'active';
  const needsReconnect = connection.status === 'needs_reauth' || connection.status === 'revoked';
  const localBusy = calendar.loadingCalendars || calendar.saving || calendar.syncing;
  const disabled = globalBusy || localBusy;
  const syncNotice = lastSync ? formatCalendarSyncNotice(lastSync) : null;

  async function handleSync() {
    setLastSync(null);
    const response = await calendar.syncNow();
    if (response) setLastSync(response);
  }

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
          <>
            <button
              type="button"
              onClick={() => (calendar.pickerOpen ? calendar.closePicker() : void calendar.openPicker())}
              disabled={disabled}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {calendar.loadingCalendars ? 'Loading…' : calendar.pickerOpen ? 'Close picker' : 'Choose calendars'}
            </button>
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={disabled}
              className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
            >
              {calendar.syncing ? 'Syncing…' : 'Sync now'}
            </button>
          </>
        ) : null}
        {needsReconnect ? (
          <button
            type="button"
            onClick={onReconnect}
            disabled={disabled}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {starting ? 'Redirecting…' : 'Reconnect'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDisconnect}
          disabled={disabled}
          aria-label={`Disconnect Google account ${connection.email}. This stops Gmail and Calendar for this account.`}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {disconnecting ? 'Disconnecting…' : 'Disconnect'}
        </button>
      </div>

      {calendar.saved ? (
        <p role="status" className="text-sm text-emerald-700">
          Calendar selection saved.
        </p>
      ) : null}
      {calendar.error ? (
        <p role="alert" className="text-sm text-red-600">
          {calendar.error}
        </p>
      ) : null}

      {active && calendar.pickerOpen ? (
        <CalendarPicker
          calendars={calendar.calendars}
          selectedIds={calendar.selectedIds}
          loading={calendar.loadingCalendars}
          saving={calendar.saving}
          onToggle={calendar.toggleCalendar}
          onSave={() => void calendar.saveSelection()}
          onClose={calendar.closePicker}
        />
      ) : null}

      {syncNotice && !calendar.error ? (
        <p
          role={syncNotice.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-sm ${noticeClassName(syncNotice.tone)}`}
        >
          {syncNotice.message}
        </p>
      ) : null}
      {lastSync ? <CalendarSyncResults sync={lastSync} /> : null}
    </li>
  );
}

export function CalendarSection({
  connections,
  loading,
  loadError,
  starting,
  disconnectingId,
  globalBusy,
  onConnect,
  onReconnect,
  onDisconnect,
  onRetry,
  onNeedsReauth,
}: CalendarSectionProps) {
  return (
    <section aria-labelledby="calendar-section-heading" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="calendar-section-heading" className="text-sm font-semibold text-zinc-900">
            Google Calendar
          </h2>
          <p className="text-xs text-zinc-500">
            Choose calendars you own and sync events manually. Shared calendars are not imported, and syncing uses no
            credits.
          </p>
        </div>
        <button
          type="button"
          onClick={onConnect}
          disabled={globalBusy}
          className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
        >
          {starting ? 'Redirecting…' : 'Connect Google Calendar'}
        </button>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-3">
        {loadError ? (
          <div className="flex flex-col gap-1">
            <p role="alert" className="text-sm text-red-600">
              {loadError}
            </p>
            <button type="button" onClick={onRetry} className="self-start text-sm font-medium text-zinc-700 underline">
              Retry
            </button>
          </div>
        ) : null}
        {loading ? (
          <p className="text-sm text-zinc-500">Loading connections…</p>
        ) : connections.length === 0 ? (
          loadError ? null : (
            <p className="text-sm text-zinc-500">No Google Calendar account connected yet.</p>
          )
        ) : (
          <ul className="flex flex-col gap-2">
            {connections.map((connection) => (
              <CalendarConnectionCard
                key={connection.id}
                connection={connection}
                starting={starting}
                globalBusy={globalBusy}
                disconnecting={disconnectingId === connection.id}
                onReconnect={() => onReconnect(connection.id)}
                onDisconnect={() => onDisconnect(connection.id)}
                onNeedsReauth={onNeedsReauth}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
