import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { UserServiceProfile } from './app.module';

export function configureHttp(
  app: INestApplication,
  profile: UserServiceProfile,
  corsOrigins: readonly string[] = [],
): void {
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  if (corsOrigins.length > 0) {
    app.enableCors({
      origin: [...corsOrigins],
      methods: ['GET', 'OPTIONS'],
      allowedHeaders: ['Authorization'],
    });
  }

  if (profile === 'internal') {
    return;
  }
  const swaggerConfig = new DocumentBuilder()
    .setTitle('User Service')
    .setVersion('0.1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'firebase');
  if (profile === 'local') {
    swaggerConfig
      .addApiKey({ type: 'apiKey', in: 'header', name: 'x-tenant-id' }, 'x-tenant-id')
      .addApiKey({ type: 'apiKey', in: 'header', name: 'x-user-id' }, 'x-user-id');
  }
  const config = swaggerConfig.build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config));
}
