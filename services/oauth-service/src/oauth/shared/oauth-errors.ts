import { Logger } from '@nestjs/common';
import type { Response } from 'express';

const fallbackLogger = new Logger('OAuth');

export class OAuthProblem extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
    readonly headers: Record<string, string> = {},
  ) {
    super(description);
  }
}

export class ClientRegistrationProblem extends OAuthProblem {
  constructor(error: string, description: string) {
    super(error, description, 400);
  }
}

export function sendOAuthError(res: Response, error: unknown, logger?: Logger): void {
  if (error instanceof OAuthProblem) {
    res
      .set({
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
        ...error.headers,
      })
      .status(error.status)
      .json({ error: error.error, error_description: error.description });
    return;
  }
  (logger ?? fallbackLogger).error(`OAuth request failed: ${error instanceof Error ? error.name : 'unknown'}`);
  res
    .set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' })
    .status(500)
    .json({ error: 'server_error', error_description: 'Server error' });
}
