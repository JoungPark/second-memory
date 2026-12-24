import type { ConnectionSummary } from '@second-memory/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnections } from './useConnections';

const mocks = vi.hoisted(() => ({
  integrationsApi: {
    listConnections: vi.fn(),
    startConnection: vi.fn(),
    deleteConnection: vi.fn(),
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
    expect(result.current.starting).toBe(false);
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
