'use client';

import { GmailSyncConflictError } from '@second-memory/client-sdk';
import type {
  ConnectionSummary,
  GmailSyncResponse,
  GoogleIntegration,
  StartConnectionRequest,
} from '@second-memory/shared-types';

type DisconnectingIntegration = {
  connectionId: string;
  integration: GoogleIntegration;
};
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
  const [disconnecting, setDisconnecting] = useState<DisconnectingIntegration[]>([]);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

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
    async (connectionId?: string, integration?: GoogleIntegration): Promise<boolean> => {
      setError(null);
      setStarting(true);
      try {
        const request: StartConnectionRequest = {
          ...(connectionId ? { connectionId } : {}),
          ...(integration ? { integration } : {}),
        };
        const response = await integrationsApi.startConnection(request);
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

  const disconnectIntegration = useCallback(
    async (connectionId: string, integration: GoogleIntegration): Promise<boolean> => {
      setError(null);
      setDisconnecting((current) => [...current, { connectionId, integration }]);
      try {
        const response = await integrationsApi.removeConnectionIntegration(connectionId, integration);
        if (active.current) {
          setConnections((current) => {
            if (response.connection === null) {
              return current.filter((connection) => connection.id !== connectionId);
            }
            const remaining = response.connection;
            return current.map((connection) => (connection.id === connectionId ? remaining : connection));
          });
        }
        return true;
      } catch (disconnectError) {
        if (active.current) setError(errorMessage(disconnectError, 'Failed to disconnect integration'));
        return false;
      } finally {
        if (active.current) {
          setDisconnecting((current) =>
            current.filter((target) => target.connectionId !== connectionId || target.integration !== integration),
          );
        }
      }
    },
    [integrationsApi],
  );

  const isDisconnecting = useCallback(
    (connectionId: string, integration: GoogleIntegration): boolean =>
      disconnecting.some((target) => target.connectionId === connectionId && target.integration === integration),
    [disconnecting],
  );

  const markNeedsReauth = useCallback((connectionId: string) => {
    setConnections((current) =>
      current.map((connection) =>
        connection.id === connectionId ? { ...connection, status: 'needs_reauth' } : connection,
      ),
    );
  }, []);

  const syncConnection = useCallback(
    async (connectionId: string): Promise<GmailSyncResponse | null> => {
      setSyncError(null);
      setSyncingId(connectionId);
      try {
        return await integrationsApi.syncGmailConnection(connectionId);
      } catch (syncFailure) {
        if (active.current) {
          if (syncFailure instanceof GmailSyncConflictError && syncFailure.code === 'NEEDS_REAUTH') {
            markNeedsReauth(connectionId);
            setSyncError('Gmail needs to be reconnected. Choose Reconnect, then sync again.');
          } else {
            setSyncError(errorMessage(syncFailure, 'Failed to sync Gmail'));
          }
        }
        return null;
      } finally {
        if (active.current) setSyncingId(null);
      }
    },
    [integrationsApi, markNeedsReauth],
  );

  return {
    connections,
    loading,
    error,
    starting,
    disconnectingId,
    disconnecting,
    isDisconnecting,
    syncingId,
    syncError,
    refresh,
    startConnection,
    disconnectConnection,
    disconnectIntegration,
    markNeedsReauth,
    syncConnection,
  };
}
