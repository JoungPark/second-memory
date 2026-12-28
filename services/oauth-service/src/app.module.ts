import { DynamicModule, Module, type Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { HealthController } from './health/health.controller';
import { IdentityModule } from './identity/identity.module';

export type OAuthServiceProfile = 'local' | 'public' | 'internal';

const controllers: Record<OAuthServiceProfile, Type<unknown>[]> = {
  public: [HealthController],
  internal: [HealthController],
  local: [HealthController],
};

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    IdentityModule,
  ],
})
export class AppModule {
  static forProfile(profile: OAuthServiceProfile): DynamicModule {
    return {
      module: AppModule,
      controllers: controllers[profile],
    };
  }
}
