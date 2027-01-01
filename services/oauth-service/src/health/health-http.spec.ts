import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureHttp } from '../app-http';
import { AppModule, type OAuthServiceProfile } from '../app.module';

async function boot(profile: OAuthServiceProfile): Promise<INestApplication> {
  const module = await Test.createTestingModule({ imports: [AppModule.forProfile(profile)] }).compile();
  const app = module.createNestApplication();
  configureHttp(app, profile, ['https://app.example.test']);
  await app.init();
  return app;
}

describe('OAuth Service scaffold HTTP', () => {
  it.each<OAuthServiceProfile>(['external', 'internal', 'local'])('%s exposes a health check', async (profile) => {
    const app = await boot(profile);
    try {
      await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok', service: 'oauth-service' });
    } finally {
      await app.close();
    }
  });

  it('allows web consent and connected-app CORS only on the external profile', async () => {
    const externalApp = await boot('external');
    try {
      const preflight = await request(externalApp.getHttpServer())
        .options('/health')
        .set('Origin', 'https://app.example.test')
        .set('Access-Control-Request-Method', 'DELETE')
        .set('Access-Control-Request-Headers', 'Authorization, Content-Type')
        .expect(204);
      expect(preflight.headers['access-control-allow-origin']).toBe('https://app.example.test');
      expect(preflight.headers['access-control-allow-methods']).toContain('DELETE');
      expect(preflight.headers['access-control-allow-headers']).toMatch(/Authorization/);
      expect(preflight.headers['access-control-allow-headers']).toMatch(/Content-Type/);
      await request(externalApp.getHttpServer()).get('/docs').expect(200);
    } finally {
      await externalApp.close();
    }

    const internalApp = await boot('internal');
    try {
      const response = await request(internalApp.getHttpServer())
        .get('/health')
        .set('Origin', 'https://app.example.test')
        .expect(200);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
      await request(internalApp.getHttpServer()).get('/docs').expect(404);
    } finally {
      await internalApp.close();
    }
  });
});
