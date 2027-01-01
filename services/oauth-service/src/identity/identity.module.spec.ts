import { UnauthorizedException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { IdentityClientService } from '@second-memory/nest-auth';
import configuration from '../config/configuration';
import { IdentityModule } from './identity.module';

const account = { userId: '11111111-1111-4111-8111-111111111111', tenantId: '22222222-2222-4222-8222-222222222222' };

describe('OAuth Service identity client', () => {
  const previousEnvironment = process.env;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = {
      ...previousEnvironment,
      AWS_LAMBDA_HTTP_ENDPOINT: '127.0.0.1:8080',
      AWS_REGION: 'ap-southeast-2',
      AWS_ACCESS_KEY_ID: 'test-access-key',
      AWS_SECRET_ACCESS_KEY: 'test-secret-key',
      INTERNAL_USER_SERVICE_URL: 'https://user.example.test',
    };
  });

  afterEach(() => {
    process.env = previousEnvironment;
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  async function client(): Promise<IdentityClientService> {
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, load: [configuration] }), IdentityModule],
    }).compile();
    return module.get(IdentityClientService);
  }

  it('signs resolved identity requests to the User Service internal endpoint', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(account), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect((await client()).resolveIdentity({ idToken: 'firebase-id-token' })).resolves.toEqual(account);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [address, init] = fetch.mock.calls[0];
    expect(String(address)).toBe('https://user.example.test/internal/v1/auth/resolve');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ idToken: 'firebase-id-token' });
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(headers.get('authorization')).toContain('/lambda/aws4_request');
  });

  it('maps a rejected Firebase token to unauthorized', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 'INVALID_ID_TOKEN' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect((await client()).resolveIdentity({ idToken: 'invalid-token' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
