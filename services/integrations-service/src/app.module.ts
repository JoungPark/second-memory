import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { ConnectionsModule } from './connections/connections.module';
import { GmailModule } from './gmail/gmail.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    HealthModule,
    ConnectionsModule,
    GmailModule,
  ],
})
export class AppModule {
  static forProfile(): DynamicModule {
    return {
      module: AppModule,
    };
  }
}
