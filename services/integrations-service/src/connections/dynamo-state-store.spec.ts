import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  PutItemCommand,
} from '@aws-sdk/client-dynamodb';
import { encodeOAuthStateItem, type OAuthStateRecord } from './connection-record';
import { DynamoStateStore, OAuthStateConflictError } from './dynamo-state-store';

const state: OAuthStateRecord = {
  state: 'oauth-state_1234567890',
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
  kind: 'link',
  integration: 'calendar',
  requestedScopes: [
    'openid',
    'email',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events.owned.readonly',
  ],
  codeVerifier: 'verifier_1234567890-._~',
  expiresAt: '2026-12-24T01:12:03.000000Z',
};

function fixture() {
  const send = jest.fn();
  const store = new DynamoStateStore({ send } as unknown as DynamoDBClient, 'integration-data');
  return { send, store };
}

describe('DynamoStateStore', () => {
  it('stores state with a TTL and rejects duplicate state values', async () => {
    const { store, send } = fixture();
    send.mockResolvedValueOnce({});
    await store.createState(state);
    const command = send.mock.calls[0][0] as PutItemCommand;
    expect(command).toBeInstanceOf(PutItemCommand);
    expect(command.input).toMatchObject({
      TableName: 'integration-data',
      ConditionExpression: 'attribute_not_exists(pk)',
      Item: encodeOAuthStateItem(state),
    });

    send.mockRejectedValueOnce(new ConditionalCheckFailedException({ $metadata: {}, message: 'exists' }));
    await expect(store.createState(state)).rejects.toBeInstanceOf(OAuthStateConflictError);
  });

  it('atomically consumes a state once and returns the stored record', async () => {
    const { store, send } = fixture();
    send.mockResolvedValueOnce({ Attributes: encodeOAuthStateItem(state) });
    await expect(store.consumeState(state.state, new Date('2026-12-24T01:00:00.000Z'))).resolves.toEqual(state);
    const command = send.mock.calls[0][0] as DeleteItemCommand;
    expect(command).toBeInstanceOf(DeleteItemCommand);
    expect(command.input).toMatchObject({
      TableName: 'integration-data',
      Key: { pk: { S: `STATE#${state.state}` }, sk: { S: 'STATE' } },
      ConditionExpression: 'attribute_exists(pk)',
      ReturnValues: 'ALL_OLD',
    });

    send.mockRejectedValueOnce(new ConditionalCheckFailedException({ $metadata: {}, message: 'gone' }));
    await expect(store.consumeState(state.state)).resolves.toBeUndefined();
  });

  it('rejects expired state after consuming it and ignores unknown or malformed state', async () => {
    const { store, send } = fixture();
    send.mockResolvedValueOnce({ Attributes: encodeOAuthStateItem(state) });
    await expect(store.consumeState(state.state, new Date('2026-12-24T01:12:03.000Z'))).resolves.toBeUndefined();

    await expect(store.consumeState('bad state!')).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
