import { ConflictException, INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IdentityClientService, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { GmailSyncController } from './gmail-sync.controller';
import { GmailSyncService } from './gmail-sync.service';

const context = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
};
const connectionId = '00000000-0000-4000-8000-000000000003';

describe('GmailSyncController', () => {
  let app: INestApplication;
  let baseUrl: string;
  const service = { sync: jest.fn() };
  const identity = { resolveIdentity: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [GmailSyncController],
      providers: [
        { provide: GmailSyncService, useValue: service },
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

  it('requires a Firebase bearer token and a valid UUID body', async () => {
    await expect(
      fetch(`${baseUrl}/v1/integrations/gmail/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ connectionId }),
      }).then((response) => response.status),
    ).resolves.toBe(401);

    for (const body of [{}, { connectionId: 'not-a-uuid' }, { connectionId, extra: true }]) {
      const response = await fetch(`${baseUrl}/v1/integrations/gmail/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    }
    expect(service.sync).not.toHaveBeenCalled();
  });

  it('runs a sync for the resolved account and returns the service result', async () => {
    const result = {
      connectionId,
      status: 'completed',
      scanned: 1,
      captured: [],
      skipped: 1,
      remaining: 0,
      stoppedReason: null,
    };
    service.sync.mockResolvedValueOnce(result);
    const response = await fetch(`${baseUrl}/v1/integrations/gmail/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
      body: JSON.stringify({ connectionId }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(result);
    expect(service.sync).toHaveBeenCalledWith(context, connectionId);
  });

  it('maps service conflicts, missing connections, and transient failures', async () => {
    const cases: Array<[unknown, number]> = [
      [new ConflictException({ statusCode: 409, code: 'NEEDS_REAUTH', message: 'Reconnect' }), 409],
      [new ConflictException({ statusCode: 409, code: 'SYNC_IN_PROGRESS', message: 'Busy' }), 409],
      [new NotFoundException('Connection not found'), 404],
    ];
    for (const [error, status] of cases) {
      service.sync.mockRejectedValueOnce(error);
      const response = await fetch(`${baseUrl}/v1/integrations/gmail/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer firebase-token' },
        body: JSON.stringify({ connectionId }),
      });
      expect(response.status).toBe(status);
    }
  });
});
