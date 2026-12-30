'use client';

import type { OAuthGrantSummary } from '@second-memory/client-sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOAuthApi } from './OAuthApiProvider';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useOAuthGrants() {
  const oauthApi = useOAuthApi();
  const active = useRef(false);
  const [grants, setGrants] = useState<OAuthGrantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await oauthApi.listGrants();
      if (active.current) setGrants(response.grants);
    } catch (loadError) {
      if (active.current) setError(errorMessage(loadError, 'Failed to load connected apps'));
    } finally {
      if (active.current) setLoading(false);
    }
  }, [oauthApi]);

  useEffect(() => {
    active.current = true;
    void refresh();
    return () => {
      active.current = false;
    };
  }, [refresh]);

  const revokeGrant = useCallback(
    async (grantId: string): Promise<boolean> => {
      setError(null);
      setRevokingId(grantId);
      try {
        await oauthApi.revokeGrant(grantId);
        if (active.current) setGrants((current) => current.filter((grant) => grant.grantId !== grantId));
        return true;
      } catch (revokeError) {
        if (active.current) setError(errorMessage(revokeError, 'Failed to revoke connected app'));
        return false;
      } finally {
        if (active.current) setRevokingId(null);
      }
    },
    [oauthApi],
  );

  return { grants, loading, error, revokingId, refresh, revokeGrant };
}
