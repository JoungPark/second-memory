import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CalendarSyncConflictError,
  GmailSyncConflictError,
  IntegrationNeedsReauthError,
  IntegrationsApiClient,
} from '../dist/index.js';

const baseUrl = 'https://api.example.test';
const options = { baseUrl: `${baseUrl}/`, getIdToken: async () => 'firebase-token' };
const connection = {
  id: '00000000-0000-4000-8000-000000000003',
  provider: 'google',
  email: 'alice@example.com',
  scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'],
  status: 'active',
  linkedAt: '2026-12-24T00:00:00.000000Z',
  updatedAt: '2026-12-24T00:00:00.000000Z',
};

test('lists connections using a Firebase bearer token', async (t) => {
  const payload = { connections: [connection] };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/connections`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    return Response.json(payload);
  });

  assert.deepEqual(await new IntegrationsApiClient(options).listConnections(), payload);
  assert.equal(fetch.mock.callCount(), 1);
});

test('starts a link or reconnect with an optional connection ID', async (t) => {
  const payload = { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc' };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/connections/google/start`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.headers.get('Content-Type'), 'application/json');
    return Response.json(payload);
  });

  const client = new IntegrationsApiClient(options);
  assert.deepEqual(await client.startConnection(), payload);
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), {});
  assert.deepEqual(await client.startConnection({ connectionId: connection.id }), payload);
  assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body), { connectionId: connection.id });
});

test('deletes a connection with an encoded ID and accepts HTTP 204', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/connections/${connection.id}`);
    assert.equal(init.method, 'DELETE');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    return new Response(null, { status: 204 });
  });

  await assert.doesNotReject(new IntegrationsApiClient(options).deleteConnection(connection.id));
  assert.equal(fetch.mock.callCount(), 1);
});

test('removes one integration from a connection and returns the remaining connection or null', async (t) => {
  const calendar = {
    ...connection,
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'],
  };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    return Response.json(calls.length === 1 ? { connection: calendar } : { connection: null });
  });

  const client = new IntegrationsApiClient(options);
  assert.deepEqual(await client.removeConnectionIntegration(connection.id, 'gmail'), { connection: calendar });
  assert.equal(calls[0].url, `${baseUrl}/v1/connections/${connection.id}/integrations/gmail`);
  assert.equal(calls[0].init.method, 'DELETE');
  assert.equal(calls[0].init.headers.get('Authorization'), 'Bearer firebase-token');

  assert.deepEqual(await client.removeConnectionIntegration(connection.id, 'calendar'), { connection: null });
  assert.equal(calls[1].url, `${baseUrl}/v1/connections/${connection.id}/integrations/calendar`);
  assert.equal(calls[1].init.method, 'DELETE');
});

test('encodes connection IDs and integrations in the remove-integration path', async (t) => {
  const encode = globalThis.encodeURIComponent;
  const connectionId = 'id/with space';
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, `${baseUrl}/v1/connections/${encode(connectionId)}/integrations/${encode('gmail')}`);
    return Response.json({ connection: null });
  });

  await new IntegrationsApiClient(options).removeConnectionIntegration(connectionId, 'gmail');
  assert.equal(fetch.mock.callCount(), 1);
});

test('syncs a Gmail connection and returns the sync response', async (t) => {
  const payload = {
    connectionId: connection.id,
    status: 'completed',
    scanned: 1,
    captured: [
      {
        memoryId: 'memory-1',
        subject: 'Invoice',
        sender: 'billing@example.com',
        occurredAt: '2026-12-20T10:00:00.000000Z',
        preview: 'Invoice for 100 USD.',
        sourceUrl: 'https://mail.google.com/mail/u/0/#all/message-1',
      },
    ],
    skipped: 0,
    remaining: 0,
    stoppedReason: null,
  };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/integrations/gmail/sync`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(init.body), { connectionId: connection.id });
    return Response.json(payload);
  });

  assert.deepEqual(await new IntegrationsApiClient(options).syncGmailConnection(connection.id), payload);
  assert.equal(fetch.mock.callCount(), 1);
});

test('exposes typed Gmail sync conflicts for NEEDS_REAUTH and SYNC_IN_PROGRESS', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ statusCode: 409, code: 'NEEDS_REAUTH', message: 'Reconnect Gmail' }, { status: 409 }),
  );
  await assert.rejects(new IntegrationsApiClient(options).syncGmailConnection(connection.id), (error) => {
    assert.ok(error instanceof GmailSyncConflictError);
    assert.equal(error.code, 'NEEDS_REAUTH');
    assert.equal(error.message, 'Reconnect Gmail');
    return true;
  });
});

test('lists selectable calendars for a connection', async (t) => {
  const payload = {
    connectionId: connection.id,
    calendars: [
      {
        id: 'alice@example.com',
        summary: 'alice@example.com',
        timeZone: 'Europe/Berlin',
        primary: true,
        selected: true,
      },
    ],
  };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/integrations/calendar/calendars?connectionId=${connection.id}`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    return Response.json(payload);
  });

  assert.deepEqual(await new IntegrationsApiClient(options).listCalendars(connection.id), payload);
  assert.equal(fetch.mock.callCount(), 1);
});

test('updates the calendar selection with PUT and returns the updated list', async (t) => {
  const payload = { connectionId: connection.id, calendars: [] };
  const calendarIds = ['alice@example.com', 'work@group.calendar.google.com'];
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/integrations/calendar/selection`);
    assert.equal(init.method, 'PUT');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(init.body), { connectionId: connection.id, calendarIds });
    return Response.json(payload);
  });

  assert.deepEqual(
    await new IntegrationsApiClient(options).updateCalendarSelection(connection.id, calendarIds),
    payload,
  );
  assert.equal(fetch.mock.callCount(), 1);
});

test('syncs a Calendar connection and returns per-calendar results', async (t) => {
  const payload = {
    connectionId: connection.id,
    calendars: [
      {
        calendarId: 'alice@example.com',
        summary: 'alice@example.com',
        status: 'completed',
        created: 1,
        updated: 0,
        removed: 0,
        unchanged: 0,
        remaining: 0,
        captured: [
          {
            memoryId: 'memory-1',
            title: 'Project review',
            startAt: '2026-12-29T09:00:00.000Z',
            preview: 'Project review When: Tuesday...',
            sourceUrl: 'https://calendar.google.com/event?eid=event-1',
          },
        ],
      },
    ],
  };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/integrations/calendar/sync`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.get('Authorization'), 'Bearer firebase-token');
    assert.equal(init.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(init.body), { connectionId: connection.id });
    return Response.json(payload);
  });

  assert.deepEqual(await new IntegrationsApiClient(options).syncCalendarConnection(connection.id), payload);
  assert.equal(fetch.mock.callCount(), 1);
});

test('exposes typed Calendar sync conflicts for NEEDS_REAUTH and SYNC_IN_PROGRESS', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ statusCode: 409, code: 'SYNC_IN_PROGRESS', message: 'Busy' }, { status: 409 }),
  );
  await assert.rejects(new IntegrationsApiClient(options).syncCalendarConnection(connection.id), (error) => {
    assert.ok(error instanceof CalendarSyncConflictError);
    assert.equal(error.code, 'SYNC_IN_PROGRESS');
    assert.equal(error.message, 'Busy');
    return true;
  });
});

test('maps Calendar NEEDS_REAUTH conflicts to a typed error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ statusCode: 409, code: 'NEEDS_REAUTH', message: 'Reconnect Google' }, { status: 409 }),
  );
  await assert.rejects(new IntegrationsApiClient(options).listCalendars(connection.id), (error) => {
    assert.ok(error instanceof IntegrationNeedsReauthError);
    assert.equal(error.code, 'NEEDS_REAUTH');
    assert.equal(error.message, 'Reconnect Google');
    return true;
  });
});

test('requires a Firebase token before calling integrations endpoints', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch');
  const client = new IntegrationsApiClient({ ...options, getIdToken: async () => null });
  await assert.rejects(client.listConnections(), /Not authenticated/);
  await assert.rejects(client.startConnection(), /Not authenticated/);
  await assert.rejects(client.deleteConnection(connection.id), /Not authenticated/);
  await assert.rejects(client.removeConnectionIntegration(connection.id, 'gmail'), /Not authenticated/);
  await assert.rejects(client.listCalendars(connection.id), /Not authenticated/);
  await assert.rejects(client.updateCalendarSelection(connection.id, []), /Not authenticated/);
  await assert.rejects(client.syncCalendarConnection(connection.id), /Not authenticated/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('reports integrations API errors with the service label', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('connection not found', { status: 404 }));
  await assert.rejects(
    new IntegrationsApiClient(options).deleteConnection(connection.id),
    /Integrations API request failed \(404/,
  );
  await assert.rejects(
    new IntegrationsApiClient(options).removeConnectionIntegration(connection.id, 'calendar'),
    /Integrations API request failed \(404/,
  );
});
