import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';

it('serves health without connecting to dependencies', async () => {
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
