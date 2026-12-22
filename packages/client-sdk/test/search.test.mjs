import assert from 'node:assert/strict';
import test from 'node:test';
import { InsufficientCreditsError, MemoryApiClient } from '../dist/index.js';

const baseUrl = 'https://api.example.test';
const options = { baseUrl: `${baseUrl}/`, getIdToken: async () => 'firebase-token' };

test('posts semantic search requests with a Firebase bearer token', async (t) => {
  const body = { query: 'feeling overwhelmed at work', topK: 20 };
  const payload = {
    results: [
      {
        id: 'memory-1',
        entryType: 'self_talk',
        content: 'Work reflection',
        occurredAt: '2026-12-19T06:00:00.000Z',
        score: 0.82,
      },
    ],
  };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/memories/search`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(init.body), body);
    return Response.json(payload);
  });

  assert.deepEqual(await new MemoryApiClient(options).searchMemories(body), payload);
  assert.equal(fetch.mock.callCount(), 1);
});

test('exposes a Note insufficient-credits error from semantic search', async (t) => {
  const details = {
    code: 'INSUFFICIENT_CREDITS',
    creditType: 'note',
    noteRemaining: 0,
    askRemaining: 2,
    resetsAt: '2026-12-23T00:00:00.000Z',
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json(details, { status: 429 }));

  await assert.rejects(new MemoryApiClient(options).searchMemories({ query: 'travel', topK: 20 }), (error) => {
    assert.ok(error instanceof InsufficientCreditsError);
    assert.deepEqual(error.details, details);
    return true;
  });
});
