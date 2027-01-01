import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../app.module';

describe('McpMetadataController', () => {
  let previousEnvironment: NodeJS.ProcessEnv;
  let app: INestApplication;

  beforeEach(async () => {
    previousEnvironment = process.env;
    process.env = {
      ...previousEnvironment,
      MCP_RESOURCE_URL: 'https://mcp.example.test/mcp',
      OAUTH_ISSUER_URL: 'https://oauth.example.test',
      INTERNAL_OAUTH_SERVICE_URL: 'https://oauth-internal.example.test',
    };
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    process.env = previousEnvironment;
  });

  it('serves protected resource metadata from both well-known paths', async () => {
    const expected = {
      resource: 'https://mcp.example.test/mcp',
      authorization_servers: ['https://oauth.example.test'],
      scopes_supported: ['memories:read', 'memories:write'],
      bearer_methods_supported: ['header'],
    };
    await request(app.getHttpServer()).get('/.well-known/oauth-protected-resource/mcp').expect(200, expected);
    await request(app.getHttpServer()).get('/.well-known/oauth-protected-resource').expect(200, expected);
  });
});
