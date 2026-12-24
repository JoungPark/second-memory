import { Injectable } from '@nestjs/common';

const GMAIL_API_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_LABEL_NAME = 'second-memory';

export interface GmailLabel {
  id: string;
  name: string;
}

export interface GmailMessagePart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: {
    data?: string;
    size?: number;
    attachmentId?: string;
  };
  parts?: GmailMessagePart[];
}

export interface GmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: string;
  snippet?: string;
  payload?: GmailMessagePart;
}

export interface GmailMessageList {
  messageIds: string[];
  nextPageToken?: string;
}

export class GmailApiError extends Error {
  constructor(
    message = 'Gmail API request failed',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GmailApiError';
  }
}

export class GmailLabelMissingError extends Error {
  constructor(readonly labelName: string) {
    super(`Gmail label "${labelName}" was not found`);
    this.name = 'GmailLabelMissingError';
  }
}

@Injectable()
export class GmailClient {
  async findLabelId(accessToken: string, labelName = DEFAULT_LABEL_NAME): Promise<string> {
    const expected = labelName.toLowerCase();
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ maxResults: '100' });
      if (pageToken) params.set('pageToken', pageToken);
      const payload = await this.requestJson(`${GMAIL_API_BASE_URL}/labels?${params.toString()}`, accessToken);
      const labels = Array.isArray(payload.labels) ? payload.labels : [];
      for (const label of labels) {
        if (!label || typeof label !== 'object') continue;
        const candidate = label as { id?: unknown; name?: unknown };
        if (
          typeof candidate.id === 'string' &&
          typeof candidate.name === 'string' &&
          candidate.name.toLowerCase() === expected
        ) {
          return candidate.id;
        }
      }
      pageToken =
        typeof payload.nextPageToken === 'string' && payload.nextPageToken ? payload.nextPageToken : undefined;
    } while (pageToken);
    throw new GmailLabelMissingError(labelName);
  }

  async listLabeledMessageIds(
    accessToken: string,
    labelId: string,
    options: { maxResults?: number; pageToken?: string } = {},
  ): Promise<GmailMessageList> {
    const params = new URLSearchParams({
      labelIds: labelId,
      maxResults: String(options.maxResults ?? 100),
    });
    if (options.pageToken) params.set('pageToken', options.pageToken);
    const payload = await this.requestJson(`${GMAIL_API_BASE_URL}/messages?${params.toString()}`, accessToken);
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const messageIds: string[] = [];
    for (const message of messages) {
      if (!message || typeof message !== 'object') continue;
      const id = (message as { id?: unknown }).id;
      if (typeof id !== 'string' || !id) throw new GmailApiError('Gmail API returned an invalid message');
      messageIds.push(id);
    }
    const nextPageToken =
      typeof payload.nextPageToken === 'string' && payload.nextPageToken ? payload.nextPageToken : undefined;
    return { messageIds, ...(nextPageToken === undefined ? {} : { nextPageToken }) };
  }

  async getMessage(accessToken: string, messageId: string): Promise<GmailMessage> {
    const payload = await this.requestJson(
      `${GMAIL_API_BASE_URL}/messages/${encodeURIComponent(messageId)}?format=full`,
      accessToken,
    );
    if (typeof payload.id !== 'string' || !payload.id) throw new GmailApiError('Gmail API returned an invalid message');
    return payload as unknown as GmailMessage;
  }

  private async requestJson(url: string, accessToken: string): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: 'error',
      });
    } catch {
      throw new GmailApiError();
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new GmailApiError('Gmail API request failed', response.status);
    }
    try {
      const payload = (await response.json()) as unknown;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error();
      return payload as Record<string, unknown>;
    } catch {
      throw new GmailApiError('Gmail API returned an invalid response');
    }
  }
}
