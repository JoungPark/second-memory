import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { configureHttp } from './app-http';
import { readLambdaWebAddress } from './config/lambda-web';

async function bootstrap(): Promise<void> {
  const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT;
  const address = endpoint === undefined ? undefined : readLambdaWebAddress(endpoint);
  const profile = process.env.OAUTH_SERVICE_PROFILE ?? (address ? 'internal' : 'local');
  if (profile !== 'external' && profile !== 'internal' && (profile !== 'local' || address)) {
    throw new Error('Invalid OAuth Service profile');
  }
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create(AppModule.forProfile(profile));
  const configService = app.get(ConfigService);
  configureHttp(app, profile, profile === 'internal' ? [] : (configService.get<string[]>('cors.origins') ?? []));
  app.enableShutdownHooks();
  await app.listen(address?.port ?? configService.get<number>('port') ?? 3005, address?.host ?? '127.0.0.1');
}

void bootstrap().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.message : 'OAuth service startup failed');
  process.exitCode = 1;
});
