import type { ConnectionStatus } from '@second-memory/client-sdk';

export type NoticeTone = 'success' | 'warning' | 'error';

export type IntegrationNotice = {
  message: string;
  tone: NoticeTone;
};

export const CONNECTION_STATUS_LABEL: Record<ConnectionStatus, string> = {
  active: 'Connected',
  needs_reauth: 'Reconnect needed',
  revoked: 'Revoked',
};

export const CONNECTION_STATUS_COLORS: Record<ConnectionStatus, { backgroundColor: string; color: string }> = {
  active: { backgroundColor: '#d1fae5', color: '#065f46' },
  needs_reauth: { backgroundColor: '#fef3c7', color: '#92400e' },
  revoked: { backgroundColor: '#fee2e2', color: '#991b1b' },
};

export function noticeToneStyle(tone: NoticeTone) {
  switch (tone) {
    case 'success':
      return { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0', color: '#065f46' };
    case 'warning':
      return { backgroundColor: '#fffbeb', borderColor: '#fde68a', color: '#92400e' };
    case 'error':
      return { backgroundColor: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c' };
  }
}
