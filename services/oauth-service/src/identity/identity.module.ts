import { Module } from '@nestjs/common';
import { UserServiceAuthModule } from '@second-memory/nest-auth';

@Module({
  imports: [UserServiceAuthModule],
  exports: [UserServiceAuthModule],
})
export class IdentityModule {}
