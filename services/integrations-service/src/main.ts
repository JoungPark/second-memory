import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { configureHttp } from './app-http';

async function bootstrap() {
  const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT;
  let address: { host: string; port: number } | undefined;
  if (endpoint !== undefined) {
    const { loadLambdaWebSecrets, readLambdaWebAddress } = await import('./config/lambda-web');
    address = readLambdaWebAddress(endpoint);
    await loadLambdaWebSecrets();
  }
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create(AppModule.forProfile());
  const configService = app.get(ConfigService);

  configureHttp(app, configService.get<string[]>('cors.origins') ?? [], Boolean(address));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Integrations Service')
    .setVersion('0.1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'firebase')
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  if (address) {
    await app.listen(address.port, address.host);
  } else {
    await app.listen(configService.get<number>('port') ?? 3004);
  }
}

void bootstrap().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.message : 'Integrations service startup failed');
  process.exitCode = 1;
});
