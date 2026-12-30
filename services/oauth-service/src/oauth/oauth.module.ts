import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { OAuthAuthorizationService } from './authorization/oauth-authorization.service';
import { CIMD_LOADER, HttpsCimdClientLoader } from './clients/cimd-loader';
import { OAuthClientResolverService } from './clients/oauth-client-resolver.service';
import { OAuthRegistrationService } from './clients/oauth-registration.service';
import { OAuthConsentService } from './consent/oauth-consent.service';
import { OAuthDiscoveryService } from './discovery/oauth-discovery.service';
import { OAuthGrantsService } from './grants/oauth-grants.service';
import { OAuthIntrospectionService } from './introspection/oauth-introspection.service';
import { OAuthLibraryModel } from './library/oauth-library.model';
import { DynamoOAuthRepository } from './persistence/dynamo-oauth.repository';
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
        new DynamoOAuthRepository(new DynamoDBClient({ maxAttempts: 2 }), settings.tableName),
    },
    { provide: CIMD_LOADER, useClass: HttpsCimdClientLoader },
    OAuthClientResolverService,
    {
      provide: OAUTH_CLIENT_RESOLVER,
      useExisting: OAuthClientResolverService,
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
    OAuthClientResolverService,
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
