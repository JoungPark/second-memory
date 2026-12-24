import type { GmailSyncResponse } from '@second-memory/shared-types';
import { formatCreditReset } from './useCreditAction';

export type GmailSyncNoticeTone = 'success' | 'warning' | 'error';

export interface GmailSyncNotice {
  message: string;
  tone: GmailSyncNoticeTone;
}

export function formatGmailSyncNotice(sync: GmailSyncResponse): GmailSyncNotice {
  if (sync.status === 'label_missing') {
    return {
      message:
        'No Gmail label named "second-memory" was found. Create the label in Gmail, apply it to emails you want captured, then sync again.',
      tone: 'warning',
    };
  }
  if (sync.status === 'insufficient_credits') {
    const reset = sync.resetsAt ? formatCreditReset(sync.resetsAt) : 'later';
    const remaining =
      sync.remaining > 0 ? ` ${sync.remaining} email${sync.remaining === 1 ? '' : 's'} left for the next sync.` : '';
    return {
      message: `No Ask credits remaining. Try again after ${reset}.${remaining}`,
      tone: 'error',
    };
  }
  const parts =
    sync.captured.length > 0
      ? [`Captured ${sync.captured.length} ${sync.captured.length === 1 ? 'memory' : 'memories'} from Gmail.`]
      : ['No new labelled emails were captured.'];
  if (sync.skipped > 0) parts.push(`Skipped ${sync.skipped} already captured.`);
  if (sync.remaining > 0) {
    parts.push(`${sync.remaining} email${sync.remaining === 1 ? '' : 's'} remaining for the next sync.`);
  }
  return { message: parts.join(' '), tone: 'success' };
}
