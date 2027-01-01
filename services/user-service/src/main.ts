import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureHttp } from './app-http';
import { readLambdaWebAddress } from './config/lambda-web';

async function bootstrap(): Promise<void> {
  const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT;
  const address = endpoint === undefined ? undefined : readLambdaWebAddress(endpoint);
  const profile = process.env.USER_SERVICE_PROFILE ?? (address ? 'internal' : 'local');
  if (profile !== 'external' && profile !== 'internal' && (profile !== 'local' || address)) {
    throw new Error('Invalid User Service profile');
  }
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create(AppModule.forProfile(profile));
  const origins =
    process.env.CORS_ORIGINS?.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean) ?? [];
  configureHttp(app, profile, profile === 'internal' ? [] : origins);
  app.enableShutdownHooks();
  await app.listen(address?.port ?? Number(process.env.PORT ?? 3003), address?.host ?? '127.0.0.1');
}

void bootstrap().catch(() => {
  Logger.error('User service startup failed');
  process.exitCode = 1;
});
