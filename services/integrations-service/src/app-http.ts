import { INestApplication, ValidationPipe } from '@nestjs/common';

export function configureHttp(app: INestApplication, corsOrigins: readonly string[] = [], lambdaWeb = false): void {
  app.enableCors({
    origin: [...corsOrigins],
    allowedHeaders: ['Authorization', 'Content-Type'],
    methods: lambdaWeb
      ? ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
      : ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
