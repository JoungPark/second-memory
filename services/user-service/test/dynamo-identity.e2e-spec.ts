import { CreateTableCommand, DeleteTableCommand, DynamoDBClient, ScanCommand } from '@aws-sdk/client-dynamodb';
import { randomUUID } from 'node:crypto';
import { DynamoIdentityStore } from '../src/identity/dynamodb/dynamo-identity-store';
import { UsersService } from '../src/identity/users.service';

describe('DynamoDB identity storage', () => {
  it('stores one identity for concurrent first sign-ins and returns it on later sign-ins', async () => {
    const endpoint = process.env.USER_TEST_DYNAMODB_ENDPOINT;
    if (!endpoint) throw new Error('Set USER_TEST_DYNAMODB_ENDPOINT to a disposable DynamoDB Local endpoint.');

    const client = new DynamoDBClient({
      endpoint,
      region: 'ap-southeast-2',
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    });
    const table = `user-data-${randomUUID()}`;
    const service = new UsersService(new DynamoIdentityStore(client, table));

    try {
      await client.send(
        new CreateTableCommand({
          TableName: table,
          BillingMode: 'PAY_PER_REQUEST',
          AttributeDefinitions: [
            { AttributeName: 'pk', AttributeType: 'S' },
            { AttributeName: 'sk', AttributeType: 'S' },
          ],
          KeySchema: [
            { AttributeName: 'pk', KeyType: 'HASH' },
            { AttributeName: 'sk', KeyType: 'RANGE' },
          ],
        }),
      );
      try {
        const firebaseUid = randomUUID();
        const results = await Promise.all(
          Array.from({ length: 8 }, () => service.findOrCreateByFirebaseUid(firebaseUid)),
        );
        const [account] = results;
        expect(results).toEqual(Array(8).fill(account));
        await expect(service.findOrCreateByFirebaseUid(firebaseUid)).resolves.toEqual(account);

        const { Items } = await client.send(new ScanCommand({ TableName: table, ConsistentRead: true }));
        expect(Items?.map((item) => item.pk.S).sort()).toEqual([
          `FIREBASE#${firebaseUid}`,
          `TENANT#${account.tenantId}`,
          `USER#${account.userId}`,
        ]);
      } finally {
        await client.send(new DeleteTableCommand({ TableName: table }));
      }
    } finally {
      client.destroy();
    }
  }, 30_000);
});
