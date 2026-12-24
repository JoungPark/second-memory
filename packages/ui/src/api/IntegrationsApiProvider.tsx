'use client';

import { IntegrationsApiClient } from '@second-memory/client-sdk';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider';

type IntegrationsApiContextValue = {
  integrationsApi: IntegrationsApiClient;
};

const IntegrationsApiContext = createContext<IntegrationsApiContextValue | null>(null);

type IntegrationsApiProviderProps = {
  baseUrl: string;
  children: ReactNode;
};

export function IntegrationsApiProvider({ baseUrl, children }: IntegrationsApiProviderProps) {
  const { getIdToken } = useAuth();

  const integrationsApi = useMemo(
    () =>
      new IntegrationsApiClient({
        baseUrl,
        getIdToken,
      }),
    [baseUrl, getIdToken],
  );

  const value = useMemo(() => ({ integrationsApi }), [integrationsApi]);

  return <IntegrationsApiContext.Provider value={value}>{children}</IntegrationsApiContext.Provider>;
}

export function useIntegrationsApi(): IntegrationsApiClient {
  const context = useContext(IntegrationsApiContext);

  if (!context) {
    throw new Error('useIntegrationsApi must be used within an IntegrationsApiProvider');
  }

  return context.integrationsApi;
}
