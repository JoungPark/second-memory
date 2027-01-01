import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CreditsModule } from './credits/credits.module';
import { InternalCreditsController } from './credits/internal-credits.controller';
import { PublicCreditsController } from './credits/public-credits.controller';
import { IdentityModule } from './identity/identity.module';
import { InternalIdentityController } from './identity/internal-identity.controller';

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
      external: [PublicCreditsController],
      internal: [InternalIdentityController, InternalCreditsController],
      local: [PublicCreditsController, InternalIdentityController, InternalCreditsController],
    };
    return { module: AppModule, controllers: controllers[profile] };
  }
}
