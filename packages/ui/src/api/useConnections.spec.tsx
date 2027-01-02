import { GmailSyncConflictError } from '@second-memory/client-sdk';
import type { ConnectionSummary } from '@second-memory/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnections } from './useConnections';

const mocks = vi.hoisted(() => ({
  integrationsApi: {
    listConnections: vi.fn(),
    startConnection: vi.fn(),
    deleteConnection: vi.fn(),
    removeConnectionIntegration: vi.fn(),
    syncGmailConnection: vi.fn(),
  },
}));

vi.mock('./IntegrationsApiProvider', () => ({ useIntegrationsApi: () => mocks.integrationsApi }));

const connection: ConnectionSummary = {
  id: '00000000-0000-4000-8000-000000000003',
  provider: 'google',
  email: 'alice@example.com',
  scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'],
  status: 'active',
  linkedAt: '2026-12-24T00:00:00.000000Z',
  updatedAt: '2026-12-24T00:00:00.000000Z',
};

describe('useConnections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.integrationsApi.listConnections.mockResolvedValue({ connections: [connection] });
    mocks.integrationsApi.startConnection.mockResolvedValue({
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc',
    });
    mocks.integrationsApi.deleteConnection.mockResolvedValue(undefined);
    mocks.integrationsApi.removeConnectionIntegration.mockResolvedValue({ connection: null });
    mocks.integrationsApi.syncGmailConnection.mockResolvedValue({
      connectionId: connection.id,
      status: 'completed',
      scanned: 1,
      captured: [],
      skipped: 0,
      remaining: 0,
      stoppedReason: null,
    });
  });

  it('loads connections on mount and supports refresh', async () => {
    const { result } = renderHook(() => useConnections(vi.fn()));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.connections).toEqual([connection]);
    expect(result.current.error).toBeNull();
    expect(mocks.integrationsApi.listConnections).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refresh();
    });
    expect(mocks.integrationsApi.listConnections).toHaveBeenCalledTimes(2);
  });

  it('starts a new link or reconnect and navigates to the authorization URL', async () => {
    const navigate = vi.fn();
    const { result } = renderHook(() => useConnections(navigate));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      const started = await result.current.startConnection();
      expect(started).toBe(true);
    });
    expect(mocks.integrationsApi.startConnection).toHaveBeenLastCalledWith({});
    expect(navigate).toHaveBeenLastCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=abc');

    await act(async () => {
      await result.current.startConnection(connection.id);
    });
    expect(mocks.integrationsApi.startConnection).toHaveBeenLastCalledWith({ connectionId: connection.id });

    await act(async () => {
      await result.current.startConnection(undefined, 'calendar');
    });
    expect(mocks.integrationsApi.startConnection).toHaveBeenLastCalledWith({ integration: 'calendar' });
    await act(async () => {
      await result.current.startConnection(connection.id, 'calendar');
    });
    expect(mocks.integrationsApi.startConnection).toHaveBeenLastCalledWith({
      connectionId: connection.id,
      integration: 'calendar',
    });
    expect(result.current.starting).toBe(false);
  });

  it('marks a connection as needing reauthentication', async () => {
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.markNeedsReauth(connection.id));

    expect(result.current.connections[0]?.status).toBe('needs_reauth');
  });

  it('removes a connection after disconnecting it', async () => {
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let disconnected;
    await act(async () => {
      disconnected = await result.current.disconnectConnection(connection.id);
    });
    expect(disconnected).toBe(true);
    expect(mocks.integrationsApi.deleteConnection).toHaveBeenCalledWith(connection.id);
    expect(result.current.connections).toEqual([]);
    expect(result.current.disconnectingId).toBeNull();
  });

  it('patches the remaining connection after disconnecting one integration and tracks per-integration busy state', async () => {
    const calendarScope = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
    const combined: ConnectionSummary = { ...connection, scopes: [...connection.scopes, calendarScope] };
    const gmailOnly: ConnectionSummary = { ...connection, scopes: connection.scopes };
    mocks.integrationsApi.listConnections.mockResolvedValue({ connections: [combined] });
    let resolveDisconnect!: (value: { connection: ConnectionSummary }) => void;
    mocks.integrationsApi.removeConnectionIntegration.mockReturnValue(
      new Promise((resolve) => {
        resolveDisconnect = resolve;
      }),
    );
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.disconnectIntegration(connection.id, 'calendar');
    });
    expect(result.current.isDisconnecting(connection.id, 'calendar')).toBe(true);
    expect(result.current.isDisconnecting(connection.id, 'gmail')).toBe(false);
    expect(result.current.disconnecting).toEqual([{ connectionId: connection.id, integration: 'calendar' }]);

    await act(async () => {
      resolveDisconnect({ connection: gmailOnly });
      expect(await pending).toBe(true);
    });
    expect(mocks.integrationsApi.removeConnectionIntegration).toHaveBeenCalledWith(connection.id, 'calendar');
    expect(result.current.connections).toEqual([gmailOnly]);
    expect(result.current.isDisconnecting(connection.id, 'calendar')).toBe(false);
    expect(result.current.disconnecting).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it('removes the account connection when the last integration is disconnected', async () => {
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.disconnectIntegration(connection.id, 'gmail')).toBe(true);
    });
    expect(mocks.integrationsApi.removeConnectionIntegration).toHaveBeenCalledWith(connection.id, 'gmail');
    expect(result.current.connections).toEqual([]);
    expect(result.current.isDisconnecting(connection.id, 'gmail')).toBe(false);
  });

  it('reports integration disconnect errors and keeps the connection list', async () => {
    mocks.integrationsApi.removeConnectionIntegration.mockRejectedValueOnce(new Error('Could not disconnect'));
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.disconnectIntegration(connection.id, 'calendar')).toBe(false);
    });
    expect(result.current.error).toBe('Could not disconnect');
    expect(result.current.connections).toEqual([connection]);
    expect(result.current.disconnecting).toEqual([]);
  });

  it('syncs a connection, exposes busy state, and returns the result', async () => {
    const result = {
      connectionId: connection.id,
      status: 'completed' as const,
      scanned: 1,
      captured: [
        {
          memoryId: 'memory-1',
          subject: 'Invoice',
          sender: 'billing@example.com',
          occurredAt: '2026-12-20T10:00:00.000000Z',
          preview: 'Invoice for 100 USD.',
          sourceUrl: 'https://mail.google.com/mail/u/0/#all/message-1',
        },
      ],
      skipped: 0,
      remaining: 0,
      stoppedReason: null,
    };
    let resolveSync!: (value: typeof result) => void;
    mocks.integrationsApi.syncGmailConnection.mockReturnValue(
      new Promise((resolve) => {
        resolveSync = resolve;
      }),
    );
    const { result: hook } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(hook.current.loading).toBe(false));

    let pending!: Promise<typeof result | null>;
    act(() => {
      pending = hook.current.syncConnection(connection.id);
    });
    expect(hook.current.syncingId).toBe(connection.id);
    await act(async () => {
      resolveSync(result);
      await pending;
    });
    expect(mocks.integrationsApi.syncGmailConnection).toHaveBeenCalledWith(connection.id);
    expect(await pending).toEqual(result);
    expect(hook.current.syncingId).toBeNull();
    expect(hook.current.syncError).toBeNull();
  });

  it('marks a connection needs_reauth when sync reports NEEDS_REAUTH', async () => {
    mocks.integrationsApi.syncGmailConnection.mockRejectedValueOnce(new GmailSyncConflictError('NEEDS_REAUTH'));
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.syncConnection(connection.id)).toBeNull();
    });
    expect(result.current.connections[0]?.status).toBe('needs_reauth');
    expect(result.current.syncError).toBe('Gmail needs to be reconnected. Choose Reconnect, then sync again.');
    expect(result.current.syncingId).toBeNull();
  });

  it('reports generic sync errors without discarding the connection list', async () => {
    mocks.integrationsApi.syncGmailConnection.mockRejectedValueOnce(new Error('Sync service unavailable'));
    const { result } = renderHook(() => useConnections(vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.syncConnection(connection.id)).toBeNull();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.syncError).toBe('Sync service unavailable');
    expect(result.current.connections).toEqual([connection]);
  });

  it('reports list, start, and disconnect errors without navigating or removing state', async () => {
    const navigate = vi.fn();
    mocks.integrationsApi.listConnections.mockRejectedValueOnce(new Error('List unavailable'));
    const first = renderHook(() => useConnections(navigate));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(first.result.current.error).toBe('List unavailable');

    mocks.integrationsApi.listConnections.mockResolvedValue({ connections: [connection] });
    const { result } = renderHook(() => useConnections(navigate));
    await waitFor(() => expect(result.current.loading).toBe(false));

    mocks.integrationsApi.startConnection.mockRejectedValueOnce(new Error('Could not start'));
    await act(async () => {
      expect(await result.current.startConnection()).toBe(false);
    });
    expect(result.current.error).toBe('Could not start');
    expect(navigate).not.toHaveBeenCalled();

    mocks.integrationsApi.deleteConnection.mockRejectedValueOnce(new Error('Could not disconnect'));
    await act(async () => {
      expect(await result.current.disconnectConnection(connection.id)).toBe(false);
    });
    expect(result.current.error).toBe('Could not disconnect');
    expect(result.current.connections).toEqual([connection]);
  });
});
