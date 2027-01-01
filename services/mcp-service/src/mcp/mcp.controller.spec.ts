import { ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OAuthActiveIntrospectionResponse, OAuthIntrospectionResponse } from '@second-memory/shared-types';
import { InternalApiResponseError } from '@second-memory/nest-internal-api';
import request from 'supertest';
import { AppModule } from '../app.module';
import { McpIntrospectionClient } from './auth/mcp-introspection.client';
import { McpMemoryClient } from './tools/mcp-memory.client';

const RESOURCE = 'https://mcp.example.test/mcp';
const ISSUER = 'https://oauth.example.test';
const OAUTH_SERVICE = 'https://oauth-internal.example.test';
const MEMORY_SERVICE = 'https://memory-internal.example.test';
const RESOURCE_METADATA = 'https://mcp.example.test/.well-known/oauth-protected-resource/mcp';
const ACTIVE: OAuthActiveIntrospectionResponse = {
  active: true,
  userId: 'user-a',
  tenantId: 'tenant-a',
  clientId: 'client-a',
  scopes: ['memories:read'],
  resource: RESOURCE,
  expiresAt: '2027-01-01T00:00:00.000Z',
};

describe('McpController', () => {
  let previousEnvironment: NodeJS.ProcessEnv;
  let app: INestApplication;
  let introspect: jest.Mock<Promise<OAuthIntrospectionResponse>, [string]>;
  let searchMemories: jest.Mock;
  let createMemory: jest.Mock;

  beforeEach(async () => {
    previousEnvironment = process.env;
    process.env = {
      ...previousEnvironment,
      MCP_RESOURCE_URL: RESOURCE,
      OAUTH_ISSUER_URL: ISSUER,
      INTERNAL_OAUTH_SERVICE_URL: OAUTH_SERVICE,
      INTERNAL_MEMORY_SERVICE_URL: MEMORY_SERVICE,
    };
    introspect = jest.fn();
    searchMemories = jest.fn();
    createMemory = jest.fn();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(McpIntrospectionClient)
      .useValue({ introspect })
      .overrideProvider(McpMemoryClient)
      .useValue({ searchMemories, createMemory })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    process.env = previousEnvironment;
    jest.restoreAllMocks();
  });

  const http = () => request(app.getHttpServer());

  function postMcp(body: object, token?: string) {
    const call = http()
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Content-Type', 'application/json');
    if (token !== undefined) call.set('Authorization', `Bearer ${token}`);
    return call.send(body);
  }

  it('rejects GET and DELETE on /mcp without introspecting a token', async () => {
    for (const action of ['get', 'delete'] as const) {
      const response = await http()[action]('/mcp').expect(405);
      expect(response.headers.allow).toBe('POST');
    }
    expect(introspect).not.toHaveBeenCalled();
  });

  it('challenges an initialize request without a bearer token', async () => {
    const response = await postMcp({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    }).expect(401);

    expect(response.headers['www-authenticate']).toBe(`Bearer resource_metadata="${RESOURCE_METADATA}"`);
    expect(introspect).not.toHaveBeenCalled();
  });

  it('rejects inactive and wrong-resource tokens with an invalid_token challenge', async () => {
    introspect.mockResolvedValueOnce({ active: false }).mockResolvedValueOnce({
      ...ACTIVE,
      resource: 'https://other.example.test/mcp',
    });
    const body = { jsonrpc: '2.0', id: 1, method: 'ping' };

    for (const token of ['revoked-token', 'wrong-resource-token']) {
      const response = await postMcp(body, token).expect(401);
      expect(response.headers['www-authenticate']).toBe(
        `Bearer error="invalid_token", resource_metadata="${RESOURCE_METADATA}"`,
      );
    }
    expect(introspect).toHaveBeenNthCalledWith(1, 'revoked-token');
    expect(introspect).toHaveBeenNthCalledWith(2, 'wrong-resource-token');
  });

  it('returns 503 when token introspection is unavailable', async () => {
    introspect.mockRejectedValueOnce(new ServiceUnavailableException('Authorization unavailable'));

    await postMcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, 'token').expect(503);
  });

  it('handles initialize, tools/list, and ping with a valid token and no tool scope', async () => {
    introspect.mockResolvedValue({ ...ACTIVE, scopes: [] });

    const initialized = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
      },
      'valid-token',
    ).expect(200);
    expect(initialized.headers['content-type']).toMatch(/application\/json/);
    expect(initialized.headers['mcp-session-id']).toBeUndefined();
    expect(initialized.body).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { serverInfo: { name: 'second-memory', version: '0.1.0' } },
    });

    const listed = await postMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'valid-token').expect(200);
    expect(listed.body).toMatchObject({
      jsonrpc: '2.0',
      id: 2,
      result: { tools: [{ name: 'search_memories' }, { name: 'create_memory' }] },
    });
    await postMcp({ jsonrpc: '2.0', id: 3, method: 'ping' }, 'valid-token').expect(200);
    expect(introspect).toHaveBeenCalledTimes(3);
  });

  it('returns 403 with insufficient_scope before calling a tool without the required scope', async () => {
    introspect
      .mockResolvedValueOnce({ ...ACTIVE, scopes: ['memories:write'] })
      .mockResolvedValueOnce({ ...ACTIVE, scopes: [] });

    const searchResponse = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_memories', arguments: {} } },
      'valid-token',
    ).expect(403);
    expect(searchResponse.headers['www-authenticate']).toBe(
      `Bearer error="insufficient_scope", resource_metadata="${RESOURCE_METADATA}", scope="memories:read"`,
    );

    const createResponse = await postMcp(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'create_memory', arguments: { userId: 'attacker', tenantId: 'attacker' } },
      },
      'valid-token',
    ).expect(403);
    expect(createResponse.headers['www-authenticate']).toContain('scope="memories:write"');
    expect(searchMemories).not.toHaveBeenCalled();
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('searches with the validated user context, trimmed query, and default topK', async () => {
    const results = [
      {
        id: 'memory-1',
        entryType: 'note',
        content: 'Trip to Kyoto',
        occurredAt: '2026-08-11T00:00:00.000Z',
        score: 0.92,
      },
    ];
    introspect.mockResolvedValue({ ...ACTIVE, scopes: ['memories:read'] });
    searchMemories.mockResolvedValue({ results });

    const response = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search_memories', arguments: { query: '  travel plans  ' } },
      },
      'valid-token',
    ).expect(200);

    expect(searchMemories).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-a',
        tenantId: 'tenant-a',
        clientId: 'client-a',
        resource: RESOURCE,
        scopes: ['memories:read'],
      }),
      { query: 'travel plans', topK: 10 },
    );
    expect(response.body).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [{ type: 'text', text: JSON.stringify({ results }) }],
        structuredContent: { results },
      },
    });
    expect(response.body.result.isError).toBeUndefined();
  });

  it('returns an empty successful result when search matches nothing', async () => {
    introspect.mockResolvedValue({ ...ACTIVE, scopes: ['memories:read'] });
    searchMemories.mockResolvedValue({ results: [] });

    const response = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search_memories', arguments: { query: 'missing', topK: 25 } },
      },
      'valid-token',
    ).expect(200);

    expect(searchMemories).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-a' }), {
      query: 'missing',
      topK: 25,
    });
    expect(response.body.result).toMatchObject({ structuredContent: { results: [] } });
    expect(response.body.result.isError).toBeUndefined();
  });

  it('creates a note with the validated user context and forwards the idempotency key', async () => {
    introspect.mockResolvedValue({ ...ACTIVE, scopes: ['memories:write'] });
    createMemory.mockResolvedValue({ id: 'memory-2', createdAt: '2026-08-11T00:00:00.000Z' });

    const response = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'create_memory',
          arguments: { content: 'Save this note', idempotencyKey: 'mcp-save-1' },
        },
      },
      'valid-token',
    ).expect(200);

    expect(createMemory).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-a', tenantId: 'tenant-a' }), {
      content: 'Save this note',
      idempotencyKey: 'mcp-save-1',
    });
    expect(response.body.result).toMatchObject({
      content: [{ type: 'text', text: JSON.stringify({ id: 'memory-2', createdAt: '2026-08-11T00:00:00.000Z' }) }],
      structuredContent: { id: 'memory-2', createdAt: '2026-08-11T00:00:00.000Z' },
    });
    expect(response.body.result.isError).toBeUndefined();
  });

  it('returns JSON-RPC invalid params for invalid tool arguments before calling Memory Service', async () => {
    introspect.mockResolvedValue({ ...ACTIVE, scopes: ['memories:read', 'memories:write'] });
    const invalidCalls = [
      { name: 'search_memories', arguments: { query: '   ' } },
      { name: 'search_memories', arguments: { query: 'travel', topK: 51 } },
      { name: 'search_memories', arguments: { query: 'travel', userId: 'attacker' } },
      { name: 'create_memory', arguments: { content: '   ' } },
      { name: 'create_memory', arguments: { content: 'Save this', idempotencyKey: 'x'.repeat(129) } },
      { name: 'create_memory', arguments: { content: 'Save this', userId: 'attacker' } },
    ];

    for (const [index, params] of invalidCalls.entries()) {
      const response = await postMcp(
        { jsonrpc: '2.0', id: index + 1, method: 'tools/call', params },
        'valid-token',
      ).expect(200);
      expect(response.body.error?.code).toBe(-32602);
    }
    expect(searchMemories).not.toHaveBeenCalled();
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('returns safe tool errors for upstream and credit failures', async () => {
    introspect.mockResolvedValue({ ...ACTIVE, scopes: ['memories:read', 'memories:write'] });
    searchMemories.mockRejectedValueOnce(new InternalApiResponseError(500));
    createMemory.mockRejectedValueOnce(new InternalApiResponseError(429, 'INSUFFICIENT_CREDITS'));

    const searchResponse = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search_memories', arguments: { query: 'travel' } },
      },
      'valid-token',
    ).expect(200);
    expect(searchResponse.body.result).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Could not search memories right now. Try again later.' }],
    });

    const createResponse = await postMcp(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'create_memory', arguments: { content: 'Save this note' } },
      },
      'valid-token',
    ).expect(200);
    expect(createResponse.body.result).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Not enough Note credits.' }],
    });
  });
});
