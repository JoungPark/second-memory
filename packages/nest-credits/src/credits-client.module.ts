import { Module } from '@nestjs/common';
import { InternalApiModule } from '@second-memory/nest-internal-api';
import { CreditsClientService } from './credits-client.service';

@Module({
  imports: [InternalApiModule],
  providers: [CreditsClientService],
  exports: [CreditsClientService],
})
export class CreditsClientModule {}
