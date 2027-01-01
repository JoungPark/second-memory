import { UnauthorizedException } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { configureHttp } from '../app-http';
import { AppModule, type UserServiceProfile } from '../app.module';
import { DynamoIdentityStore } from '../identity/dynamodb/dynamo-identity-store';
import { FirebaseAuthService } from '../identity/firebase-auth.service';
import { CreditsService } from './credits.service';
import { DynamoCreditsStore } from './dynamo-credits-store';

const account = { userId: randomUUID(), tenantId: randomUUID() };
const balances = { noteRemaining: 10, askRemaining: 6, resetsAt: '2026-12-10T00:00:00.000Z' };

async function boot(profile: UserServiceProfile) {
  const auth = {
    resolveIdentity: jest.fn(async (token: string) => {
      if (token !== 'valid-token') throw new UnauthorizedException('Invalid Firebase token');
      return account;
    }),
  };
  const credits = {
    balance: jest.fn().mockResolvedValue(balances),
    charge: jest.fn().mockResolvedValue({ outcome: 'insufficient_credits', ...balances, askRemaining: 0 }),
    refund: jest.fn().mockResolvedValue({ outcome: 'refunded' }),
  };
  const module = await Test.createTestingModule({ imports: [AppModule.forProfile(profile)] })
    .overrideProvider(DynamoIdentityStore)
    .useValue({})
    .overrideProvider(DynamoCreditsStore)
    .useValue({})
    .overrideProvider(FirebaseAuthService)
    .useValue(auth)
    .overrideProvider(CreditsService)
    .useValue(credits)
    .compile();
  const app = module.createNestApplication();
  configureHttp(app, profile, ['https://demo.example.test']);
  await app.init();
  return { app, http: app.getHttpServer(), credits };
}

describe('credit HTTP contracts', () => {
  it('exposes the Firebase-authenticated balance and only allows configured web origins', async () => {
    const { app, http, credits } = await boot('external');
    try {
      await request(http).get('/v1/credits').expect(401);
      await request(http).get('/v1/credits').set('Authorization', 'Bearer invalid').expect(401);
      await request(http)
        .get('/v1/credits?userId=another-account')
        .set('Authorization', 'Bearer valid-token')
        .set('Origin', 'https://demo.example.test')
        .expect('Access-Control-Allow-Origin', 'https://demo.example.test')
        .expect('Cache-Control', 'no-store')
        .expect(200, balances);
      expect(credits.balance).toHaveBeenCalledTimes(1);
      expect(credits.balance).toHaveBeenCalledWith(account);
      const deniedOrigin = await request(http)
        .get('/v1/credits')
        .set('Authorization', 'Bearer valid-token')
        .set('Origin', 'https://elsewhere.example.test')
        .expect(200);
      expect(deniedOrigin.headers['access-control-allow-origin']).toBeUndefined();
      await request(http).post('/internal/v1/credits/charge').send({}).expect(404);
      await request(http).post('/internal/v1/credits/refund').send({}).expect(404);
      await request(http).post('/internal/v1/auth/resolve').send({}).expect(404);

      await request(http).get('/docs').expect(200).expect('Content-Type', /html/);
      await request(http).get('/docs/swagger-ui-bundle.js').expect(200);
      const response = await request(http).get('/docs-json').expect(200).expect('Content-Type', /json/);
      const document = response.body as OpenAPIObject;
      expect(Object.keys(document.paths)).toEqual(['/v1/credits']);
      expect(document.components?.securitySchemes).toEqual({
        firebase: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      });
      expect(document.paths['/v1/credits']?.get?.security).toEqual([{ firebase: [] }]);
    } finally {
      await app.close();
    }
  });

  it('serves local Swagger docs for external and internal routes', async () => {
    const { app, http } = await boot('local');
    try {
      const response = await request(http).get('/docs-json').expect(200).expect('Content-Type', /json/);
      const document = response.body as OpenAPIObject;
      expect(Object.keys(document.paths).sort()).toEqual([
        '/internal/v1/auth/resolve',
        '/internal/v1/credits/charge',
        '/internal/v1/credits/refund',
        '/v1/credits',
      ]);
      expect(document.components?.securitySchemes).toEqual({
        firebase: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'x-tenant-id': { type: 'apiKey', in: 'header', name: 'x-tenant-id' },
        'x-user-id': { type: 'apiKey', in: 'header', name: 'x-user-id' },
      });
      expect(document.paths['/v1/credits']?.get?.security).toEqual([{ firebase: [] }]);
      for (const path of ['/internal/v1/auth/resolve', '/internal/v1/credits/charge', '/internal/v1/credits/refund']) {
        expect(document.paths[path]?.post?.security).toEqual(
          expect.arrayContaining([{ 'x-tenant-id': [] }, { 'x-user-id': [] }]),
        );
      }
    } finally {
      await app.close();
    }
  });

  it('hides Swagger docs on the internal profile', async () => {
    const { app, http } = await boot('internal');
    try {
      await request(http).get('/docs').expect(404);
      await request(http).get('/docs-json').expect(404);
    } finally {
      await app.close();
    }
  });

  it('accepts integration_memory as a charge kind on the internal credit route', async () => {
    const { app, http, credits } = await boot('internal');
    const headers = { 'x-tenant-id': account.tenantId, 'x-user-id': account.userId };
    const body = { chargeId: randomUUID(), kind: 'integration_memory' };
    try {
      await request(http)
        .post('/internal/v1/credits/charge')
        .set(headers)
        .send(body)
        .expect(200, { outcome: 'insufficient_credits', ...balances, askRemaining: 0 });
      expect(credits.charge).toHaveBeenCalledWith(account, body);
    } finally {
      await app.close();
    }
  });

  it('validates internal requests and uses HTTP 200 for credit outcomes', async () => {
    const { app, http, credits } = await boot('internal');
    const headers = { 'x-tenant-id': account.tenantId, 'x-user-id': account.userId };
    const refund = { chargeId: randomUUID() };
    const body = { ...refund, kind: 'ask_message' };
    try {
      await request(http).get('/v1/credits').expect(404);
      await request(http).post('/internal/v1/credits/charge').send(body).expect(400);
      await request(http)
        .post('/internal/v1/credits/charge')
        .set(headers)
        .send({ ...body, chargeId: null })
        .expect(400);
      await request(http)
        .post('/internal/v1/credits/charge')
        .set(headers)
        .send({ ...body, kind: 'bad' })
        .expect(400);
      await request(http)
        .post('/internal/v1/credits/charge')
        .set(headers)
        .send(body)
        .expect(200, { outcome: 'insufficient_credits', ...balances, askRemaining: 0 });
      expect(credits.charge).toHaveBeenCalledTimes(1);
      expect(credits.charge).toHaveBeenCalledWith(account, body);
      await request(http)
        .post('/internal/v1/credits/refund')
        .set(headers)
        .send(refund)
        .expect(200, { outcome: 'refunded' });
      expect(credits.refund).toHaveBeenCalledWith(account, refund);
    } finally {
      await app.close();
    }
  });
});
