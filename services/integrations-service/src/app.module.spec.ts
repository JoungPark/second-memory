import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';

afterEach(() => jest.restoreAllMocks());

it('serves health without connecting to dependencies', async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    INTEGRATION_DATA_TABLE_NAME: 'health-test-integrations',
    GOOGLE_TOKEN_KMS_KEY_ARN: 'arn:aws:kms:us-east-1:123456789012:key/health-test',
    GOOGLE_OAUTH_CLIENT_ID: 'health-test-client',
    GOOGLE_OAUTH_CLIENT_SECRET: 'health-test-secret',
    GOOGLE_OAUTH_REDIRECT_URI: 'http://localhost:3004/v1/connections/google/callback',
    WEB_CONNECTIONS_RETURN_URL: 'https://localhost:3000',
  });
  const module = await Test.createTestingModule({
    imports: [AppModule.forProfile()],
  }).compile();
  const app = module.createNestApplication();
  await app.listen(0, '127.0.0.1');
  try {
    const response = await fetch(`${await app.getUrl()}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      service: 'integrations-service',
    });
  } finally {
    await app.close();
  }
});
