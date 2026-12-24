import { extractEmailContent } from './email-content';
import type { GmailMessage, GmailMessagePart } from './gmail.client';

function encode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function message(payload: GmailMessagePart, overrides: Partial<GmailMessage> = {}): GmailMessage {
  return {
    id: 'message-1',
    internalDate: String(Date.parse('2026-12-20T10:00:00.000Z')),
    payload: {
      ...payload,
      headers: [
        { name: 'Subject', value: ' Invoice for January ' },
        { name: 'From', value: ' Billing <billing@example.com> ' },
        ...(payload.headers ?? []),
      ],
    },
    ...overrides,
  };
}

describe('extractEmailContent', () => {
  it('prefers text/plain over html and ignores attachments', () => {
    const extracted = extractEmailContent(
      message({
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              {
                mimeType: 'multipart/related',
                parts: [
                  { mimeType: 'text/plain', body: { data: encode('Plain body') } },
                  { mimeType: 'text/html', body: { data: encode('<p>HTML body</p>') } },
                ],
              },
              { mimeType: 'text/plain', filename: 'plain.txt', body: { data: encode('Attachment text') } },
              { mimeType: 'text/html', body: { data: encode('<p>Nested HTML fallback</p>'), attachmentId: 'att-1' } },
            ],
          },
          { mimeType: 'application/pdf', filename: 'invoice.pdf', body: { attachmentId: 'att-2' } },
        ],
      }),
    );

    expect(extracted).toEqual({
      subject: 'Invoice for January',
      sender: 'Billing <billing@example.com>',
      occurredAt: '2026-12-20T10:00:00.000000Z',
      text: 'Plain body',
    });
  });

  it('falls back to stripped html when no text/plain body exists', () => {
    const extracted = extractEmailContent(
      message({
        mimeType: 'multipart/alternative',
        parts: [
          {
            mimeType: 'text/html',
            body: {
              data: encode(
                '<style>.hidden{display:none}</style><p>Hello &amp; welcome</p><script>alert(1)</script><div>Line&nbsp;two</div>',
              ),
            },
          },
        ],
      }),
    );

    expect(extracted.text).toBe('Hello & welcome\nLine two');
  });

  it('ignores html attachments and empty bodies', () => {
    const withOnlyAttachment = extractEmailContent(
      message({
        mimeType: 'text/html',
        filename: 'email.html',
        body: { data: encode('<p>Attachment HTML</p>') },
      }),
    );
    expect(withOnlyAttachment.text).toBe('');

    const empty = extractEmailContent(
      message({
        mimeType: 'multipart/alternative',
        parts: [{ mimeType: 'text/plain', body: { data: encode('   \n ') } }],
      }),
    );
    expect(empty.text).toBe('');
  });

  it('caps long bodies at the configured limit', () => {
    const extracted = extractEmailContent(message({ mimeType: 'text/plain', body: { data: encode('x'.repeat(50)) } }), {
      maxChars: 12,
    });
    expect(extracted.text).toBe('x'.repeat(12));

    const defaultCapped = extractEmailContent(
      message({ mimeType: 'text/plain', body: { data: encode('y'.repeat(25_000)) } }),
    );
    expect(defaultCapped.text).toHaveLength(20_000);

    expect(() => extractEmailContent(message({ mimeType: 'text/plain' }), { maxChars: 0 })).toThrow(
      'maxChars must be a positive integer',
    );
  });

  it('falls back to the Date header when internalDate is absent', () => {
    const extracted = extractEmailContent(
      message(
        {
          mimeType: 'text/plain',
          body: { data: encode('Body') },
          headers: [{ name: 'Date', value: 'Sun, 20 Dec 2026 10:00:00 GMT' }],
        },
        { internalDate: undefined },
      ),
    );
    expect(extracted.occurredAt).toBe('2026-12-20T10:00:00.000000Z');
  });
});
