import { DynamicModule, Module, type Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { HealthController } from './health/health.controller';
import { IdentityModule } from './identity/identity.module';
import { OAuthAuthorizationController } from './oauth/authorization/oauth-authorization.controller';
import { OAuthRegistrationController } from './oauth/clients/oauth-registration.controller';
import { OAuthAuthorizationConsentController } from './oauth/consent/oauth-authorization-consent.controller';
import { OAuthDiscoveryController } from './oauth/discovery/oauth-discovery.controller';
import { OAuthGrantsController } from './oauth/grants/oauth-grants.controller';
import { OAuthIntrospectionController } from './oauth/introspection/oauth-introspection.controller';
import { OAuthModule } from './oauth/oauth.module';
import { OAuthTokenController } from './oauth/tokens/oauth-token.controller';

export type OAuthServiceProfile = 'local' | 'external' | 'internal';

const externalControllers = [
  OAuthDiscoveryController,
  OAuthAuthorizationController,
  OAuthRegistrationController,
  OAuthTokenController,
  OAuthAuthorizationConsentController,
  OAuthGrantsController,
];

const internalControllers = [OAuthIntrospectionController];

const controllers: Record<OAuthServiceProfile, Type<unknown>[]> = {
  external: [HealthController, ...externalControllers],
  internal: [HealthController, ...internalControllers],
  local: [HealthController, ...externalControllers, ...internalControllers],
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
