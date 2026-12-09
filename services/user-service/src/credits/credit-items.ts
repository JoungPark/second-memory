import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { CREDIT_ACTION_KINDS, type CreditActionKind, type RequestContext } from '@second-memory/shared-types';

type Item = Record<string, AttributeValue>;
export type CreditCounts = { noteRemaining: number; askRemaining: number };
export type AuditRecord = {
  kind: CreditActionKind;
  creditDay: string;
  netCredits: 0 | 1;
};

export const creditField = (kind: CreditActionKind): keyof CreditCounts =>
  kind === 'capture' ? 'noteRemaining' : 'askRemaining';

export const creditKey = ({ userId }: RequestContext, sortKey: string) => ({
  pk: { S: `USER#${userId}` },
  sk: { S: sortKey },
});

export const balanceKey = (account: RequestContext, day: string) => creditKey(account, `CREDIT_DAY#${day}`);

export const chargeKey = (account: RequestContext, chargeId: string) => creditKey(account, `CREDIT_CHARGE#${chargeId}`);

export function decodeBalance(item: Item): CreditCounts {
  const noteRemaining = Number(item.noteRemaining?.N);
  const askRemaining = Number(item.askRemaining?.N);
  if (![noteRemaining, askRemaining].every((count) => Number.isSafeInteger(count) && count >= 0)) {
    throw new Error('Invalid credit balance');
  }
  return { noteRemaining, askRemaining };
}

export function decodeAudit(item: Item): AuditRecord {
  const kind = CREDIT_ACTION_KINDS.find((value) => value === item.kind?.S);
  const creditDay = item.creditDay?.S;
  const netCredits = Number(item.netCredits?.N);
  if (!kind || !creditDay || (netCredits !== 0 && netCredits !== 1)) {
    throw new Error('Invalid credit audit row');
  }
  return { kind, creditDay, netCredits };
}
