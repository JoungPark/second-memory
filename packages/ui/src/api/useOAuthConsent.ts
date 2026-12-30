'use client';

import type { OAuthConsentDetails } from '@second-memory/client-sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOAuthApi } from './OAuthApiProvider';

function defaultNavigate(url: string): void {
  window.location.assign(url);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useOAuthConsent(requestId: string, navigate: (url: string) => void = defaultNavigate) {
  const oauthApi = useOAuthApi();
  const active = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const [details, setDetails] = useState<OAuthConsentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setLoading(true);
    setError(null);
    try {
      const nextDetails = await oauthApi.getConsentDetails(requestId, request.signal);
      if (active.current && pending.current === request) setDetails(nextDetails);
    } catch (loadError) {
      if (active.current && pending.current === request) {
        setDetails(null);
        setError(errorMessage(loadError, 'Failed to load authorization request'));
      }
    } finally {
      if (active.current && pending.current === request) {
        setLoading(false);
        pending.current = null;
      }
    }
  }, [oauthApi, requestId]);

  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      pending.current?.abort();
      pending.current = null;
    };
  }, [load]);

  const decide = useCallback(
    async (approve: boolean): Promise<boolean> => {
      setError(null);
      setSubmitting(true);
      try {
        const result = await oauthApi.decideConsent(requestId, { approve });
        navigate(result.redirectUrl);
        return true;
      } catch (decisionError) {
        if (active.current) setError(errorMessage(decisionError, 'Failed to submit authorization decision'));
        return false;
      } finally {
        if (active.current) setSubmitting(false);
      }
    },
    [navigate, oauthApi, requestId],
  );

  return { details, loading, error, submitting, decide, retry: load };
}
