export type GmailSyncStatus = 'completed' | 'label_missing' | 'insufficient_credits';
export type GmailSyncStoppedReason = 'batch_limit' | 'insufficient_credits' | null;

export interface GmailSyncRequest {
  connectionId: string;
}

export interface CapturedEmailMemory {
  memoryId: string;
  subject: string;
  sender: string;
  occurredAt: string;
  preview: string;
  sourceUrl: string;
}

export interface GmailSyncResponse {
  connectionId: string;
  status: GmailSyncStatus;
  scanned: number;
  captured: CapturedEmailMemory[];
  skipped: number;
  remaining: number;
  stoppedReason: GmailSyncStoppedReason;
  askRemaining?: number;
  resetsAt?: string;
}
