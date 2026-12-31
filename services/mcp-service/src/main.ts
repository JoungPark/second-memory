import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { readLambdaWebAddress } from './config/lambda-web';

async function bootstrap(): Promise<void> {
  const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT;
  const address = endpoint === undefined ? undefined : readLambdaWebAddress(endpoint);
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  app.enableShutdownHooks();
  await app.listen(address?.port ?? configService.get<number>('port') ?? 3006, address?.host ?? '127.0.0.1');
}

void bootstrap().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.message : 'MCP service startup failed');
  process.exitCode = 1;
});
