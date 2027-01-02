import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IdentityClientService, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';

const context = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};
const connectionId = '00000000-0000-4000-8000-000000000003';

describe('ConnectionsController', () => {
  let app: INestApplication;
  let baseUrl: string;
  const service = {
    start: jest.fn(),
    handleCallback: jest.fn(),
    list: jest.fn(),
    remove: jest.fn(),
    removeIntegration: jest.fn(),
  };
  const identity = { resolveIdentity: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ConnectionsController],
      providers: [
        { provide: ConnectionsService, useValue: service },
        { provide: IdentityClientService, useValue: identity },
        UserServiceAuthGuard,
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    identity.resolveIdentity.mockResolvedValue(context);
  });

  it('rejects unauthenticated protected routes without calling the service', async () => {
    for (const request of [
      fetch(`${baseUrl}/v1/connections/google/start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      fetch(`${baseUrl}/v1/connections`),
      fetch(`${baseUrl}/v1/connections/${connectionId}`, { method: 'DELETE' }),
      fetch(`${baseUrl}/v1/connections/${connectionId}/integrations/calendar`, { method: 'DELETE' }),
    ]) {
      expect((await request).status).toBe(401);
    }
    expect(service.start).not.toHaveBeenCalled();
    expect(service.list).not.toHaveBeenCalled();
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.removeIntegration).not.toHaveBeenCalled();
  });

  it('validates start bodies and returns the authorization URL with HTTP 200', async () => {
    service.start.mockResolvedValueOnce({ authorizationUrl: 'https://accounts.google.com/oauth' });
    const response = await fetch(`${baseUrl}/v1/connections/google/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
      body: JSON.stringify({ connectionId, integration: 'calendar' }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ authorizationUrl: 'https://accounts.google.com/oauth' });
    expect(identity.resolveIdentity).toHaveBeenCalledWith({ idToken: 'firebase-token' });
    expect(service.start).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ connectionId, integration: 'calendar' }),
    );

    for (const body of [
      { connectionId: 'not-a-uuid' },
      { integration: 'slack' },
      { integration: 42 },
      { extra: true },
    ]) {
      const invalid = await fetch(`${baseUrl}/v1/connections/google/start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
        body: JSON.stringify(body),
      });
      expect(invalid.status).toBe(400);
    }
    expect(service.start).toHaveBeenCalledTimes(1);

    service.start.mockRejectedValueOnce(new NotFoundException('Connection not found'));
    const missing = await fetch(`${baseUrl}/v1/connections/google/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
      body: JSON.stringify({ connectionId }),
    });
    expect(missing.status).toBe(404);
  });

  it('lists connections for the authenticated context', async () => {
    const connections = [
      {
        id: connectionId,
        provider: 'google' as const,
        email: 'alice@example.com',
        scopes: ['openid'],
        status: 'active' as const,
        linkedAt: '2026-12-24T00:00:00.000000Z',
        updatedAt: '2026-12-24T00:00:00.000000Z',
      },
    ];
    service.list.mockResolvedValueOnce({ connections });
    const response = await fetch(`${baseUrl}/v1/connections`, {
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ connections });
    expect(service.list).toHaveBeenCalledWith(context);
  });

  it('deletes owned connections with HTTP 204 and maps missing connections to 404', async () => {
    service.remove.mockResolvedValueOnce(undefined);
    const deleted = await fetch(`${baseUrl}/v1/connections/${connectionId}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(deleted.status).toBe(204);
    expect(service.remove).toHaveBeenCalledWith(context, connectionId);

    service.remove.mockRejectedValueOnce(new NotFoundException('Connection not found'));
    const missing = await fetch(`${baseUrl}/v1/connections/${connectionId}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(missing.status).toBe(404);
  });

  it('removes one integration from an owned connection and validates the integration', async () => {
    const remaining = {
      id: connectionId,
      provider: 'google' as const,
      email: 'alice@example.com',
      scopes: ['openid', 'https://www.googleapis.com/auth/userinfo.email'],
      status: 'active' as const,
      linkedAt: '2026-12-24T00:00:00.000000Z',
      updatedAt: '2026-12-24T00:00:00.000000Z',
    };
    service.removeIntegration.mockResolvedValueOnce({ connection: remaining });
    const response = await fetch(`${baseUrl}/v1/connections/${connectionId}/integrations/calendar`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ connection: remaining });
    expect(service.removeIntegration).toHaveBeenCalledWith(context, connectionId, 'calendar');

    service.removeIntegration.mockResolvedValueOnce({ connection: null });
    const removed = await fetch(`${baseUrl}/v1/connections/${connectionId}/integrations/gmail`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toEqual({ connection: null });

    const invalid = await fetch(`${baseUrl}/v1/connections/${connectionId}/integrations/slack`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(invalid.status).toBe(400);
    expect(service.removeIntegration).toHaveBeenCalledTimes(2);

    service.removeIntegration.mockRejectedValueOnce(new NotFoundException('Connection not found'));
    const missing = await fetch(`${baseUrl}/v1/connections/${connectionId}/integrations/calendar`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer firebase-token' },
    });
    expect(missing.status).toBe(404);
  });

  it('handles the unauthenticated callback with a redirect to the configured result', async () => {
    service.handleCallback.mockResolvedValueOnce({
      result: 'connected',
      redirectUrl: 'https://localhost:3000/integrations?result=connected',
    });
    const response = await fetch(`${baseUrl}/v1/connections/google/callback?code=auth-code&state=oauth-state`, {
      redirect: 'manual',
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://localhost:3000/integrations?result=connected');
    expect(service.handleCallback).toHaveBeenCalledWith({
      code: 'auth-code',
      state: 'oauth-state',
      error: undefined,
    });

    service.handleCallback.mockResolvedValueOnce({
      result: 'invalid_state',
      redirectUrl: 'https://localhost:3000/integrations?result=invalid_state',
    });
    const repeated = await fetch(
      `${baseUrl}/v1/connections/google/callback?state=a&state=b&code=auth-code&error=access_denied`,
      { redirect: 'manual' },
    );
    expect(repeated.status).toBe(302);
    expect(service.handleCallback).toHaveBeenLastCalledWith({
      code: 'auth-code',
      state: undefined,
      error: 'access_denied',
    });
    expect(identity.resolveIdentity).not.toHaveBeenCalled();
  });
});
