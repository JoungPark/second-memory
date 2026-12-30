import { DynamicModule, Module, type Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { HealthController } from './health/health.controller';
import { IdentityModule } from './identity/identity.module';
import { OAuthAuthorizationController } from './oauth/authorization/oauth-authorization.controller';
import { OAuthRegistrationController } from './oauth/clients/oauth-registration.controller';
import { OAuthDiscoveryController } from './oauth/discovery/oauth-discovery.controller';
import { OAuthModule } from './oauth/oauth.module';
import { OAuthTokenController } from './oauth/tokens/oauth-token.controller';

export type OAuthServiceProfile = 'local' | 'public' | 'internal';

const publicControllers = [
  OAuthDiscoveryController,
  OAuthAuthorizationController,
  OAuthRegistrationController,
  OAuthTokenController,
];

const controllers: Record<OAuthServiceProfile, Type<unknown>[]> = {
  public: [HealthController, ...publicControllers],
  internal: [HealthController],
  local: [HealthController, ...publicControllers],
};

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    IdentityModule,
    OAuthModule,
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
