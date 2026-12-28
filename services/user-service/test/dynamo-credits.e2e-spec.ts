import { CreateTableCommand, DeleteTableCommand, DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';
import { ConfigService } from '@nestjs/config';
import type { ChargeCreditRequest } from '@second-memory/shared-types';
import { randomUUID } from 'node:crypto';
import { CreditsService } from '../src/credits/credits.service';
import { DynamoCreditsStore } from '../src/credits/dynamo-credits-store';
import { DynamoIdentityStore } from '../src/identity/dynamodb/dynamo-identity-store';
import { UsersService } from '../src/identity/users.service';

function ask(): ChargeCreditRequest {
  return { kind: 'ask_message', chargeId: randomUUID() };
}

describe('DynamoDB credit transactions', () => {
  const table = `user-data-credits-${randomUUID()}`;
  let client: DynamoDBClient;
  let users: UsersService;
  let credits: CreditsService;
  let tableCreated = false;

  beforeAll(async () => {
    const endpoint = process.env.USER_TEST_DYNAMODB_ENDPOINT;
    if (!endpoint) throw new Error('Set USER_TEST_DYNAMODB_ENDPOINT to a disposable DynamoDB Local endpoint.');
    client = new DynamoDBClient({
      endpoint,
      region: 'ap-southeast-2',
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    });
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
    tableCreated = true;
    users = new UsersService(new DynamoIdentityStore(client, table));
    credits = new CreditsService(
      new DynamoCreditsStore(client, table),
      new ConfigService({ NOTE_DAILY_CREDIT_LIMIT: '1', ASK_DAILY_CREDIT_LIMIT: '1' }),
    );
  });

  afterAll(async () => {
    try {
      if (tableCreated) await client.send(new DeleteTableCommand({ TableName: table }));
    } finally {
      client?.destroy();
    }
  });

  afterEach(() => jest.restoreAllMocks());

  it('charges the last Ask credit once and keeps Note credits and other accounts usable', async () => {
    const first = await users.findOrCreateByFirebaseUid(randomUUID());
    const second = await users.findOrCreateByFirebaseUid(randomUUID());
    const requests = [ask(), ask()];
    const responses = await Promise.all(requests.map((action) => credits.charge(first, action)));
    expect(responses.map(({ outcome }) => outcome).sort()).toEqual(['charged', 'insufficient_credits']);
    const winner = requests[responses.findIndex(({ outcome }) => outcome === 'charged')];
    await expect(credits.charge(first, winner)).resolves.toMatchObject({ outcome: 'charged', askRemaining: 0 });
    await expect(credits.charge(first, { ...winner, kind: 'capture' })).resolves.toEqual({
      outcome: 'charge_conflict',
    });
    await expect(credits.charge(first, { ...ask(), kind: 'capture' })).resolves.toMatchObject({
      outcome: 'charged',
      noteRemaining: 0,
      askRemaining: 0,
    });
    await expect(credits.balance(second)).resolves.toMatchObject({ noteRemaining: 1, askRemaining: 1 });
    await expect(credits.charge({ ...first, tenantId: second.tenantId }, winner)).rejects.toMatchObject({
      status: 403,
    });
  }, 15_000);

  it('refunds the original day once and keeps a new charge separate from a refunded charge', async () => {
    const account = await users.findOrCreateByFirebaseUid(randomUUID());
    const day = '2026-12-09';
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(`${day}T23:59:59.000Z`));
    const action = ask();
    await expect(credits.charge(account, action)).resolves.toMatchObject({
      outcome: 'charged',
      askRemaining: 0,
      resetsAt: '2026-12-10T00:00:00.000Z',
    });

    clock.mockReturnValue(Date.parse('2026-12-10T00:00:10.000Z'));
    const outcomes = await Promise.all([credits.refund(account, action), credits.refund(account, action)]);
    expect(outcomes.map(({ outcome }) => outcome).sort()).toEqual(['already_refunded', 'refunded']);
    await expect(credits.balance(account)).resolves.toMatchObject({
      askRemaining: 1,
      resetsAt: '2026-12-11T00:00:00.000Z',
    });
    const { Item } = await client.send(
      new GetItemCommand({
        TableName: table,
        Key: { pk: { S: `USER#${account.userId}` }, sk: { S: `CREDIT_DAY#${day}` } },
        ConsistentRead: true,
      }),
    );
    expect(Item?.askRemaining?.N).toBe('1');

    const next = ask();
    await expect(credits.charge(account, next)).resolves.toMatchObject({
      outcome: 'charged',
      askRemaining: 0,
    });
    await expect(credits.refund(account, action)).resolves.toEqual({ outcome: 'already_refunded' });
    await expect(credits.balance(account)).resolves.toMatchObject({ askRemaining: 0 });
    await expect(credits.refund(account, next)).resolves.toEqual({ outcome: 'refunded' });
    await expect(credits.charge(account, action)).resolves.toEqual({ outcome: 'already_refunded' });
    await expect(credits.balance(account)).resolves.toMatchObject({ askRemaining: 1 });
  }, 15_000);

  it('uses one credit when two internal calls carry the same charge ID', async () => {
    const account = await users.findOrCreateByFirebaseUid(randomUUID());
    const charge = ask();
    const responses = await Promise.all([credits.charge(account, charge), credits.charge(account, charge)]);
    expect(responses).toEqual([
      expect.objectContaining({ outcome: 'charged', askRemaining: 0 }),
      expect.objectContaining({ outcome: 'charged', askRemaining: 0 }),
    ]);
  }, 15_000);
});
