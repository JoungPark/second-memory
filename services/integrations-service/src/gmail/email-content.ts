import { toInstant } from '../connections/connection-record';
import type { GmailMessage, GmailMessagePart } from './gmail.client';

export const DEFAULT_MAX_EMAIL_TEXT_LENGTH = 20_000;

export interface ExtractedEmailContent {
  subject: string;
  sender: string;
  occurredAt?: string;
  text: string;
}

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)));
}

function htmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isAttachment(part: GmailMessagePart): boolean {
  if (part.filename?.trim()) return true;
  if (part.body?.attachmentId) return true;
  const disposition = part.headers?.find((header) => header.name?.toLowerCase() === 'content-disposition')?.value;
  return Boolean(disposition && /^\s*attachment\b/i.test(disposition));
}

function bodyText(part: GmailMessagePart): string | undefined {
  if (isAttachment(part)) return undefined;
  const data = part.body?.data;
  if (!data) return undefined;
  const decoded = decodeBase64Url(data).trim();
  if (!decoded) return undefined;
  if (part.mimeType?.toLowerCase() === 'text/html') {
    const text = htmlToText(decoded);
    return text || undefined;
  }
  return decoded;
}

function findTextBody(part: GmailMessagePart | undefined): string | undefined {
  if (!part) return undefined;
  const mimeType = part.mimeType?.toLowerCase();
  if (mimeType === 'text/plain') {
    const text = bodyText(part);
    if (text) return text;
  }
  for (const child of part.parts ?? []) {
    const text = findTextBody(child);
    if (text) return text;
  }
  if (mimeType === 'text/html') {
    const text = bodyText(part);
    if (text) return text;
  }
  return undefined;
}

function header(message: GmailMessage, name: string): string | undefined {
  const headers = message.payload?.headers ?? [];
  return headers.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value;
}

function emailOccurredAt(message: GmailMessage): string | undefined {
  if (message.internalDate && /^\d+$/.test(message.internalDate)) {
    const date = new Date(Number(message.internalDate));
    if (Number.isFinite(date.getTime())) return toInstant(date);
  }
  const headerDate = header(message, 'Date');
  if (headerDate) {
    const date = new Date(headerDate);
    if (Number.isFinite(date.getTime())) return toInstant(date);
  }
  return undefined;
}

export function extractEmailContent(message: GmailMessage, options: { maxChars?: number } = {}): ExtractedEmailContent {
  const maxChars = options.maxChars ?? DEFAULT_MAX_EMAIL_TEXT_LENGTH;
  if (!Number.isSafeInteger(maxChars) || maxChars < 1) {
    throw new Error('maxChars must be a positive integer');
  }
  const rawText = findTextBody(message.payload) ?? '';
  const text = rawText.length > maxChars ? rawText.slice(0, maxChars) : rawText;
  return {
    subject: header(message, 'Subject')?.trim() ?? '',
    sender: header(message, 'From')?.trim() ?? '',
    occurredAt: emailOccurredAt(message),
    text,
  };
}
