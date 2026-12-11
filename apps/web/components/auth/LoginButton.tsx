'use client';

import { LoginButton as SharedLoginButton } from '@second-memory/ui';

import styles from './SignInScreen.module.css';

export function LoginButton() {
  return (
    <SharedLoginButton>
      {({ loading, signInWithGoogle }) => (
        <button type="button" className={styles.button} disabled={loading} onClick={() => void signInWithGoogle()}>
          {loading ? 'Loading…' : 'Sign in with Google'}
          <span aria-hidden="true">→</span>
        </button>
      )}
    </SharedLoginButton>
  );
}
