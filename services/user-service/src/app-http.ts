import { INestApplication, ValidationPipe } from '@nestjs/common';

export function configureHttp(app: INestApplication, corsOrigins: readonly string[] = []): void {
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  if (corsOrigins.length > 0) {
    app.enableCors({
      origin: [...corsOrigins],
      methods: ['GET', 'OPTIONS'],
      allowedHeaders: ['Authorization'],
    });
  }
}
