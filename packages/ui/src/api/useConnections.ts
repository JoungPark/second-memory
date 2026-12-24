'use client';

import type { ConnectionSummary } from '@second-memory/shared-types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIntegrationsApi } from './IntegrationsApiProvider';

function defaultNavigate(url: string): void {
  window.location.assign(url);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useConnections(navigate: (url: string) => void = defaultNavigate) {
  const integrationsApi = useIntegrationsApi();
  const active = useRef(false);
  const [connections, setConnections] = useState<ConnectionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await integrationsApi.listConnections();
      if (active.current) setConnections(response.connections);
    } catch (loadError) {
      if (active.current) setError(errorMessage(loadError, 'Failed to load connections'));
    } finally {
      if (active.current) setLoading(false);
    }
  }, [integrationsApi]);

  useEffect(() => {
    active.current = true;
    void refresh();
    return () => {
      active.current = false;
    };
  }, [refresh]);

  const startConnection = useCallback(
    async (connectionId?: string): Promise<boolean> => {
      setError(null);
      setStarting(true);
      try {
        const response = await integrationsApi.startConnection(connectionId ? { connectionId } : {});
        navigate(response.authorizationUrl);
        return true;
      } catch (startError) {
        if (active.current) setError(errorMessage(startError, 'Failed to start Google connection'));
        return false;
      } finally {
        if (active.current) setStarting(false);
      }
    },
    [integrationsApi, navigate],
  );

  const disconnectConnection = useCallback(
    async (connectionId: string): Promise<boolean> => {
      setError(null);
      setDisconnectingId(connectionId);
      try {
        await integrationsApi.deleteConnection(connectionId);
        if (active.current) {
          setConnections((current) => current.filter((connection) => connection.id !== connectionId));
        }
        return true;
      } catch (disconnectError) {
        if (active.current) setError(errorMessage(disconnectError, 'Failed to disconnect account'));
        return false;
      } finally {
        if (active.current) setDisconnectingId(null);
      }
    },
    [integrationsApi],
  );

  return {
    connections,
    loading,
    error,
    starting,
    disconnectingId,
    refresh,
    startConnection,
    disconnectConnection,
  };
}
