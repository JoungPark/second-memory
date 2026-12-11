import { Module } from '@nestjs/common';
import { InternalApiModule } from '@second-memory/nest-internal-api';
import { IdentityClientService } from './identity-client.service';
import { UserServiceAuthGuard } from './user-service-auth.guard';

@Module({
  imports: [InternalApiModule],
  providers: [IdentityClientService, UserServiceAuthGuard],
  exports: [IdentityClientService, UserServiceAuthGuard],
})
export class UserServiceAuthModule {}
