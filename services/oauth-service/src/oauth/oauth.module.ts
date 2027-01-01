import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { OAuthAuthorizationService } from './authorization/oauth-authorization.service';
import { CIMD_LOADER, HttpsCimdClientLoader } from './clients/cimd-loader';
import { CimdDcrClientResolver } from './clients/cimd-dcr-client-resolver';
import { OAuthRegistrationService } from './clients/oauth-registration.service';
import { OAuthConsentService } from './consent/oauth-consent.service';
import { OAuthDiscoveryService } from './discovery/oauth-discovery.service';
import { OAuthGrantsService } from './grants/oauth-grants.service';
import { OAuthIntrospectionService } from './introspection/oauth-introspection.service';
import { OAuthLibraryModel } from './library/oauth-library.model';
import { DynamoOAuthStore } from './persistence/dynamo-oauth.store';
import { OAUTH_REPOSITORY } from './persistence/oauth-repository';
import { OAUTH_CLIENT_RESOLVER } from './shared/oauth-client';
import { OAuthSettings } from './shared/oauth-settings';
import { OAuthTokenService } from './tokens/oauth-token.service';

@Module({
  providers: [
    OAuthSettings,
    {
      provide: OAUTH_REPOSITORY,
      inject: [OAuthSettings],
      useFactory: (settings: OAuthSettings) =>
        new DynamoOAuthStore(new DynamoDBClient({ maxAttempts: 2 }), settings.tableName),
    },
    { provide: CIMD_LOADER, useClass: HttpsCimdClientLoader },
    CimdDcrClientResolver,
    {
      provide: OAUTH_CLIENT_RESOLVER,
      useExisting: CimdDcrClientResolver,
    },
    OAuthRegistrationService,
    OAuthLibraryModel,
    OAuthDiscoveryService,
    OAuthTokenService,
    OAuthAuthorizationService,
    OAuthConsentService,
    OAuthGrantsService,
    OAuthIntrospectionService,
  ],
  exports: [
    OAuthSettings,
    CimdDcrClientResolver,
    OAuthRegistrationService,
    OAuthDiscoveryService,
    OAuthTokenService,
    OAuthAuthorizationService,
    OAuthConsentService,
    OAuthGrantsService,
    OAuthIntrospectionService,
  ],
})
export class OAuthModule {}
