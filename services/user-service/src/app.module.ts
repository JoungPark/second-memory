import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CreditsModule } from './credits/credits.module';
import { InternalCreditsController } from './credits/internal-credits.controller';
import { CreditsController } from './credits/credits.controller';
import { IdentityModule } from './identity/identity.module';
import { InternalAuthController } from './identity/internal-auth.controller';

export type UserServiceProfile = 'local' | 'external' | 'internal';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [() => ({ firebase: { projectId: process.env.FIREBASE_PROJECT_ID } })],
    }),
    IdentityModule,
    CreditsModule,
  ],
})
export class AppModule {
  static forProfile(profile: UserServiceProfile): DynamicModule {
    const controllers = {
      external: [CreditsController],
      internal: [InternalAuthController, InternalCreditsController],
      local: [CreditsController, InternalAuthController, InternalCreditsController],
    };
    return { module: AppModule, controllers: controllers[profile] };
  }
}
