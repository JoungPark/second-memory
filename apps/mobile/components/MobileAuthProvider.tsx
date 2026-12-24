import {
  AskApiProvider,
  AuthProvider as SharedAuthProvider,
  IntegrationsApiProvider,
  MemoryApiProvider,
} from '@second-memory/ui';
import { useEffect, type ReactNode } from 'react';

import { getAskApiBaseUrl, getIntegrationsApiBaseUrl, getMemoryApiBaseUrl } from '@/lib/api/base-url';
import { getFirebaseAuth } from '@/lib/firebase/client';
import { configureGoogleSignIn, signInWithGoogle } from '@/lib/firebase/sign-in';

type MobileAuthProviderProps = {
  children: ReactNode;
};

export function MobileAuthProvider({ children }: MobileAuthProviderProps) {
  useEffect(() => {
    configureGoogleSignIn();
  }, []);

  return (
    <SharedAuthProvider getAuth={getFirebaseAuth} signIn={signInWithGoogle}>
      <MemoryApiProvider baseUrl={getMemoryApiBaseUrl()}>
        <AskApiProvider baseUrl={getAskApiBaseUrl()}>
          <IntegrationsApiProvider baseUrl={getIntegrationsApiBaseUrl()}>{children}</IntegrationsApiProvider>
        </AskApiProvider>
      </MemoryApiProvider>
    </SharedAuthProvider>
  );
}
