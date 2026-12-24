import { describe, expect, it } from 'vitest';
import { formatGmailSyncNotice } from './gmailSyncNotice';
import { formatCreditReset } from './useCreditAction';

const base = {
  connectionId: '00000000-0000-4000-8000-000000000003',
  scanned: 1,
  captured: [],
  skipped: 0,
  remaining: 0,
  stoppedReason: null,
};

describe('formatGmailSyncNotice', () => {
  it('reports captured, skipped, and remaining counts for a completed sync', () => {
    expect(
      formatGmailSyncNotice({
        ...base,
        status: 'completed',
        captured: [
          {
            memoryId: 'memory-1',
            subject: 'Invoice',
            sender: 'billing@example.com',
            occurredAt: '2026-12-20T10:00:00.000000Z',
            preview: 'Invoice memory',
            sourceUrl: 'https://mail.google.com/mail/u/0/#all/message-1',
          },
        ],
        skipped: 2,
        remaining: 1,
        stoppedReason: 'batch_limit',
      }),
    ).toEqual({
      message: 'Captured 1 memory from Gmail. Skipped 2 already captured. 1 email remaining for the next sync.',
      tone: 'success',
    });

    expect(formatGmailSyncNotice({ ...base, status: 'completed' })).toEqual({
      message: 'No new labelled emails were captured.',
      tone: 'success',
    });
  });

  it('explains how to create the missing label', () => {
    expect(formatGmailSyncNotice({ ...base, status: 'label_missing' })).toMatchObject({
      tone: 'warning',
      message: expect.stringContaining('second-memory'),
    });
  });

  it('reports insufficient Ask credits with the reset time and remaining emails', () => {
    const resetsAt = '2026-12-25T00:00:00.000Z';
    expect(
      formatGmailSyncNotice({
        ...base,
        status: 'insufficient_credits',
        remaining: 2,
        stoppedReason: 'insufficient_credits',
        askRemaining: 0,
        resetsAt,
      }),
    ).toEqual({
      message: `No Ask credits remaining. Try again after ${formatCreditReset(resetsAt)}. 2 emails left for the next sync.`,
      tone: 'error',
    });
  });
});
