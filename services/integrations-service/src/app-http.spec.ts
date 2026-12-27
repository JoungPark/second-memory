import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureHttp } from './app-http';

@Controller()
class TestController {
  @Get('ping')
  ping(): string {
    return 'ok';
  }
}

describe('configureHttp', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [TestController] }).compile();
    app = module.createNestApplication();
    configureHttp(app, ['https://localhost:3000'], true);
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows PUT in browser CORS preflight for Lambda Web', async () => {
    const response = await fetch(`${await app.getUrl()}/v1/integrations/calendar/selection`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://localhost:3000',
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('https://localhost:3000');
    expect(response.headers.get('access-control-allow-methods')).toContain('PUT');
  });
});
