import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdentityStore } from './identity-store';
import { FirebaseAuthService } from './firebase-auth.service';
import { UsersService } from './users.service';

@Module({
  exports: [FirebaseAuthService],
  providers: [
    FirebaseAuthService,
    UsersService,
    {
      provide: IdentityStore,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const table = config.get<string>('USER_DATA_TABLE_NAME')?.trim();
        if (!table) throw new Error('USER_DATA_TABLE_NAME is required');
        return new IdentityStore(new DynamoDBClient({ maxAttempts: 2 }), table);
      },
    },
  ],
})
export class IdentityModule {}
