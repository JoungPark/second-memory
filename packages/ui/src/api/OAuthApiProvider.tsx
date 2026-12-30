'use client';

import { OAuthApiClient } from '@second-memory/client-sdk';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider';

type OAuthApiContextValue = {
  oauthApi: OAuthApiClient;
};

const OAuthApiContext = createContext<OAuthApiContextValue | null>(null);

type OAuthApiProviderProps = {
  baseUrl: string;
  children: ReactNode;
};

export function OAuthApiProvider({ baseUrl, children }: OAuthApiProviderProps) {
  const { getIdToken } = useAuth();

  const oauthApi = useMemo(() => new OAuthApiClient({ baseUrl, getIdToken }), [baseUrl, getIdToken]);

  const value = useMemo(() => ({ oauthApi }), [oauthApi]);

  return <OAuthApiContext.Provider value={value}>{children}</OAuthApiContext.Provider>;
}

export function useOAuthApi(): OAuthApiClient {
  const context = useContext(OAuthApiContext);

  if (!context) {
    throw new Error('useOAuthApi must be used within an OAuthApiProvider');
  }

  return context.oauthApi;
}
