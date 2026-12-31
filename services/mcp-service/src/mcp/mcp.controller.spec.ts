import { ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OAuthActiveIntrospectionResponse, OAuthIntrospectionResponse } from '@second-memory/shared-types';
import request from 'supertest';
import { AppModule } from '../app.module';
import { McpIntrospectionClient } from './auth/mcp-introspection.client';

const RESOURCE = 'https://mcp.example.test/mcp';
const ISSUER = 'https://oauth.example.test';
const OAUTH_SERVICE = 'https://oauth-internal.example.test';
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

  beforeEach(async () => {
    previousEnvironment = process.env;
    process.env = {
      ...previousEnvironment,
      MCP_RESOURCE_URL: RESOURCE,
      OAUTH_ISSUER_URL: ISSUER,
      OAUTH_SERVICE_URL: OAUTH_SERVICE,
    };
    introspect = jest.fn();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(McpIntrospectionClient)
      .useValue({ introspect })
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
    expect(listed.body).toMatchObject({ jsonrpc: '2.0', id: 2, result: { tools: [] } });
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
  });
});
