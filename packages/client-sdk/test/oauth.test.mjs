import assert from 'node:assert/strict';
import test from 'node:test';
import { OAuthApiClient, OAuthConsentRequestUnavailableError } from '../dist/index.js';

const baseUrl = 'https://api.example.test';
const options = { baseUrl: `${baseUrl}/`, getIdToken: async () => 'firebase-token' };
const requestId = 'request/with spaces';
const grantId = '00000000-0000-4000-8000-000000000043';

const details = {
  clientName: 'Claude',
  scopes: ['memories:read'],
  resource: 'https://mcp.example.test',
  redirectUri: 'https://claude.example.test/callback',
  redirectHost: 'claude.example.test',
  expiresAt: '2026-12-31T00:10:00.000Z',
};

test('reads consent details using a Firebase bearer token', async (t) => {
  const { signal } = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/oauth/authorizations/request%2Fwith%20spaces`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.signal, signal);
    return Response.json(details);
  });

  assert.deepEqual(await new OAuthApiClient(options).getConsentDetails(requestId, signal), details);
  assert.equal(fetch.mock.callCount(), 1);
});

test('sends an approve or deny decision for the consent request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/oauth/authorizations/request%2Fwith%20spaces/decision`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.headers.get('Content-Type'), 'application/json');
    return Response.json({ redirectUrl: 'https://claude.example.test/callback?code=abc&state=xyz' });
  });

  const client = new OAuthApiClient(options);
  const approved = await client.decideConsent(requestId, { approve: true });
  assert.equal(approved.redirectUrl, 'https://claude.example.test/callback?code=abc&state=xyz');
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), { approve: true });

  await client.decideConsent(requestId, { approve: false });
  assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body), { approve: false });
});

test('maps missing or expired consent requests to a typed error', async (t) => {
  const responses = [
    Response.json({ error: 'invalid_request' }, { status: 404 }),
    Response.json({ error: 'invalid_request' }, { status: 400 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const client = new OAuthApiClient(options);

  await assert.rejects(client.getConsentDetails(requestId), (error) => {
    assert.ok(error instanceof OAuthConsentRequestUnavailableError);
    assert.equal(error.message, 'This authorization request is invalid or expired.');
    return true;
  });
  await assert.rejects(client.decideConsent(requestId, { approve: true }), (error) => {
    assert.ok(error instanceof OAuthConsentRequestUnavailableError);
    return true;
  });
});

test('keeps the existing error for other consent failures', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('broken', { status: 500 }));
  await assert.rejects(
    new OAuthApiClient(options).getConsentDetails(requestId),
    /^Error: OAuth API request failed \(500/,
  );
});

test('lists connected apps and revokes a grant by encoded ID', async (t) => {
  const payload = {
    grants: [
      {
        grantId,
        clientId: 'https://claude.example.test/client.json',
        clientName: 'Claude',
        scopes: ['memories:read', 'memories:write'],
        resource: 'https://mcp.example.test',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
    ],
  };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init.method === 'DELETE') {
      assert.equal(url, `${baseUrl}/v1/oauth/grants/${grantId}`);
      assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
      return new Response(null, { status: 204 });
    }
    assert.equal(url, `${baseUrl}/v1/oauth/grants`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    return Response.json(payload);
  });

  const client = new OAuthApiClient(options);
  assert.deepEqual(await client.listGrants(), payload);
  await assert.doesNotReject(client.revokeGrant(grantId));
  assert.equal(fetch.mock.callCount(), 2);
});
