import type { ConnectionStatus, GoogleIntegration } from '@second-memory/client-sdk';

export type NoticeTone = 'success' | 'warning' | 'error';

export interface ResultNotice {
  message: string;
  tone: NoticeTone;
}

export function noticeClassName(tone: NoticeTone): string {
  switch (tone) {
    case 'success':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'warning':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'error':
      return 'border-red-200 bg-red-50 text-red-700';
  }
}

export function connectionStatusLabel(status: ConnectionStatus): string {
  switch (status) {
    case 'active':
      return 'Connected';
    case 'needs_reauth':
      return 'Reconnect needed';
    case 'revoked':
      return 'Revoked';
    default:
      return 'Unknown';
  }
}

export function connectionStatusClassName(status: ConnectionStatus): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-100 text-emerald-800';
    case 'needs_reauth':
      return 'bg-amber-100 text-amber-800';
    case 'revoked':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-zinc-100 text-zinc-700';
  }
}

export function resultNotice(result: string, integration: GoogleIntegration | null): ResultNotice {
  const service = integration === 'calendar' ? 'Google Calendar' : 'Gmail';
  switch (result) {
    case 'connected':
      return { message: `${service} connected.`, tone: 'success' };
    case 'reconnected':
      return { message: `${service} reconnected.`, tone: 'success' };
    case 'denied':
      return { message: `Google access was denied. ${service} was not connected.`, tone: 'error' };
    case 'missing_scope':
      return {
        message: `${service} permissions were not granted. Allow the required Google access and try again.`,
        tone: 'error',
      };
    case 'missing_refresh_token':
      return { message: 'Google did not return offline access. Try connecting again.', tone: 'error' };
    case 'invalid_state':
      return { message: 'The connection request expired or was already used. Start again.', tone: 'error' };
    default:
      return { message: `Could not connect ${service}. Try again.`, tone: 'error' };
  }
}
