'use client';

import type { ConnectionSummary, GoogleIntegration } from '@second-memory/client-sdk';
import { disconnectIntegrationConfirmation } from '@second-memory/ui';

type DisconnectConfirmDialogProps = {
  connection: ConnectionSummary;
  integration: GoogleIntegration;
  disconnecting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function DisconnectConfirmDialog({
  connection,
  integration,
  disconnecting,
  onConfirm,
  onCancel,
}: DisconnectConfirmDialogProps) {
  const { title, message } = disconnectIntegrationConfirmation(connection, integration);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="disconnect-dialog-title"
        aria-describedby="disconnect-dialog-message"
        className="flex w-full max-w-md flex-col gap-4 rounded-lg bg-white p-4 shadow-lg"
      >
        <h2 id="disconnect-dialog-title" className="text-base font-semibold text-zinc-900">
          {title}
        </h2>
        <p id="disconnect-dialog-message" className="text-sm text-zinc-600">
          {message}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={disconnecting}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={disconnecting}
            className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {disconnecting ? 'Disconnecting…' : 'Disconnect'}
          </button>
        </div>
      </div>
    </div>
  );
}
