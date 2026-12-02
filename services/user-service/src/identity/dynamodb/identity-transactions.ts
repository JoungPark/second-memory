import {
  DynamoDBClient,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  type TransactWriteItem,
} from '@aws-sdk/client-dynamodb';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

export function isRetryableCancellation(error: unknown): boolean {
  if (!(error instanceof TransactionCanceledException)) return false;
  const retryable = [
    'None',
    'ConditionalCheckFailed',
    'TransactionConflict',
    'ProvisionedThroughputExceeded',
    'ThrottlingError',
  ];
  return !error.CancellationReasons?.some(({ Code }) => Code && !retryable.includes(Code));
}

export function isAmbiguousWrite(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { $metadata, code } = error as Error & { $metadata?: { httpStatusCode?: number }; code?: string };
  return (
    ($metadata?.httpStatusCode ?? 0) >= 500 ||
    ['TransactionInProgressException', 'TimeoutError', 'RequestTimeout', 'AbortError'].includes(error.name) ||
    ['ECONNRESET', 'ETIMEDOUT', 'EPIPE'].includes(code ?? '')
  );
}

export function waitForContention(attempt: number, signal?: AbortSignal): Promise<void> {
  return setTimeout(25 * 2 ** attempt + Math.random() * 50, undefined, { signal });
}

export async function writeTransaction(
  client: DynamoDBClient,
  items: TransactWriteItem[],
  signal?: AbortSignal,
): Promise<void> {
  const command = new TransactWriteItemsCommand({ TransactItems: items, ClientRequestToken: randomUUID() });
  for (let attempt = 0; ; attempt++) {
    const requestSignal = AbortSignal.timeout(2_000);
    const abortSignal = signal ? AbortSignal.any([requestSignal, signal]) : requestSignal;
    try {
      await client.send(command, { abortSignal });
      return;
    } catch (error) {
      if (attempt === 1 || signal?.aborted || !isAmbiguousWrite(error)) throw error;
      await waitForContention(attempt, signal);
    }
  }
}
