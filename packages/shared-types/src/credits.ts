export const CREDIT_ACTION_KINDS = ['capture', 'ask_message', 'ask_summary', 'integration_memory'] as const;
export type CreditActionKind = (typeof CREDIT_ACTION_KINDS)[number];

export interface CreditsBalance {
  noteRemaining: number;
  askRemaining: number;
  resetsAt: string;
}

export interface InsufficientCreditsResponse extends CreditsBalance {
  code: 'INSUFFICIENT_CREDITS';
  creditType: 'note' | 'ask';
}

export interface RefundCreditRequest {
  chargeId: string;
}

export interface ChargeCreditRequest extends RefundCreditRequest {
  kind: CreditActionKind;
}

export type ChargeCreditResponse =
  | ({ outcome: 'charged' | 'insufficient_credits' } & CreditsBalance)
  | { outcome: 'already_refunded' | 'charge_conflict' };

export interface RefundCreditResponse {
  outcome: 'refunded' | 'already_refunded' | 'not_found';
}
