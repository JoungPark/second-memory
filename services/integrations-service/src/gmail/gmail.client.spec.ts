import { GmailApiError, GmailClient, GmailLabelMissingError } from './gmail.client';

afterEach(() => jest.restoreAllMocks());

describe('GmailClient', () => {
  it('finds the second-memory label case-insensitively across label pages', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          labels: [{ id: 'INBOX', name: 'INBOX' }],
          nextPageToken: 'page-2',
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          labels: [
            { id: 'Label_1', name: 'Work' },
            { id: 'Label_2', name: 'Second-Memory' },
          ],
        }),
      );

    await expect(new GmailClient().findLabelId('access-token')).resolves.toBe('Label_2');
    expect(fetchMock.mock.calls[0][0]).toBe('https://gmail.googleapis.com/gmail/v1/users/me/labels?maxResults=100');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/labels?maxResults=100&pageToken=page-2',
    );
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toEqual({ Authorization: 'Bearer access-token' });
      expect(init?.method).toBe('GET');
    }
  });

  it('throws a typed label-missing error when second-memory does not exist', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ labels: [{ id: 'Label_1', name: 'Work' }] }));
    const error = await new GmailClient().findLabelId('access-token').catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(GmailLabelMissingError);
    expect(error).toMatchObject({ labelName: 'second-memory' });
  });

  it('lists labelled message IDs with pagination options', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        messages: [{ id: 'message-1', threadId: 'thread-1' }, { id: 'message-2' }],
        nextPageToken: 'next-page',
      }),
    );
    await expect(
      new GmailClient().listLabeledMessageIds('access-token', 'Label_2', { maxResults: 50, pageToken: 'page-1' }),
    ).resolves.toEqual({ messageIds: ['message-1', 'message-2'], nextPageToken: 'next-page' });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages?labelIds=Label_2&maxResults=50&pageToken=page-1',
    );

    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}));
    await expect(new GmailClient().listLabeledMessageIds('access-token', 'Label_2')).resolves.toEqual({
      messageIds: [],
    });
  });

  it('fetches full messages and validates responses', async () => {
    const payload = {
      id: 'message-1',
      internalDate: '1766481600000',
      payload: { mimeType: 'text/plain', headers: [], body: { data: 'aGVsbG8=' } },
    };
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(payload));
    await expect(new GmailClient().getMessage('access-token', 'message-1')).resolves.toEqual(payload);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/message-1?format=full',
    );

    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ messages: [{ id: 123 }] }))
      .mockResolvedValueOnce(Response.json({ payload: {} }));
    await expect(new GmailClient().listLabeledMessageIds('access-token', 'Label_2')).rejects.toBeInstanceOf(
      GmailApiError,
    );
    await expect(new GmailClient().getMessage('access-token', 'message-1')).rejects.toBeInstanceOf(GmailApiError);
  });

  it('maps HTTP and transport failures to GmailApiError', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('quota exceeded', { status: 429 }))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(Response.json(['not-an-object']));
    const client = new GmailClient();
    await expect(client.findLabelId('access-token')).rejects.toMatchObject({ name: 'GmailApiError', status: 429 });
    await expect(client.findLabelId('access-token')).rejects.toBeInstanceOf(GmailApiError);
    await expect(client.findLabelId('access-token')).rejects.toThrow('invalid response');
  });
});
