import assert from 'node:assert/strict';
import test from 'node:test';
import { AskApiClient, InsufficientCreditsError, MemoryApiClient, UserApiClient } from '../dist/index.js';

const baseUrl = 'https://api.example.test';
const getIdToken = async () => 'firebase-token';
const options = { baseUrl: `${baseUrl}/`, getIdToken };
const balance = { noteRemaining: 0, askRemaining: 1, resetsAt: '2026-12-12T00:00:00.000Z' };

test('reads both credit balances using a Firebase bearer token', async (t) => {
  const { signal } = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/credits`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.signal, signal);
    return Response.json(balance);
  });

  assert.deepEqual(await new UserApiClient(options).getCredits(signal), balance);
  assert.equal(fetch.mock.callCount(), 1);
});

test('requires a Firebase token before requesting credits', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch');
  const client = new UserApiClient({ ...options, getIdToken: async () => null });
  await assert.rejects(client.getCredits(), /Not authenticated/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('rejects invalid balance reads', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...balance, askRemaining: -1 }));
  await assert.rejects(new UserApiClient(options).getCredits(), /invalid credit balance/);
});

test('exposes typed credit errors for Capture, Ask send, and summary save', async (t) => {
  const ask = new AskApiClient(options);
  const cases = [
    ['note', () => new MemoryApiClient(options).createMemory({ entryType: 'self_talk', content: 'Note' })],
    ['ask', () => ask.sendMessage({ message: 'Question' })],
    ['ask', () => ask.endSession({ sessionId: 'test-session' })],
  ];
  let response;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response, { status: 429 }));

  for (const [creditType, request] of cases) {
    response = {
      ...balance,
      ...(creditType === 'ask' ? { askRemaining: 0 } : {}),
      code: 'INSUFFICIENT_CREDITS',
      creditType,
    };
    await assert.rejects(request, (error) => {
      assert.ok(error instanceof InsufficientCreditsError);
      assert.deepEqual(error.details, response);
      return true;
    });
  }
});

test('keeps the existing errors for other HTTP responses', async (t) => {
  const creditError = { ...balance, code: 'INSUFFICIENT_CREDITS', creditType: 'note' };
  const responses = [
    new Response('try later', { status: 429 }),
    Response.json({ code: 'RATE_LIMITED' }, { status: 429 }),
    Response.json({ ...creditError, noteRemaining: -1 }, { status: 429 }),
    Response.json({ ...creditError, resetsAt: 'tomorrow' }, { status: 429 }),
    Response.json(creditError, { status: 503 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const ask = new AskApiClient(options);

  while (responses.length > 0) {
    const { status } = responses[0];
    await assert.rejects(ask.sendMessage({ message: 'Question' }), (error) => {
      assert.equal(error.constructor, Error);
      assert.ok(error.message.startsWith(`Ask API request failed (${status}`));
      return true;
    });
  }
});
