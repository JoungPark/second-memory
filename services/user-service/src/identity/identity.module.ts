import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DynamoIdentityStore } from './dynamodb/dynamo-identity-store';
import { FirebaseAuthService } from './firebase-auth.service';
import { UsersService } from './users.service';

@Module({
  exports: [FirebaseAuthService],
  providers: [
    FirebaseAuthService,
    UsersService,
    {
      provide: DynamoIdentityStore,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const table = config.get<string>('USER_DATA_TABLE_NAME')?.trim();
        if (!table) throw new Error('USER_DATA_TABLE_NAME is required');
        return new DynamoIdentityStore(new DynamoDBClient({ maxAttempts: 2 }), table);
      },
    },
  ],
})
export class IdentityModule {}
