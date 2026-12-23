import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  PutItemCommand,
} from '@aws-sdk/client-dynamodb';
import {
  decodeOAuthStateItem,
  encodeOAuthStateItem,
  isOAuthState,
  oauthStateKey,
  type OAuthStateRecord,
} from './connection-record';

export class OAuthStateConflictError extends Error {
  constructor() {
    super('OAuth state already exists');
  }
}

export class DynamoStateStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  async createState(record: OAuthStateRecord): Promise<void> {
    const item = encodeOAuthStateItem(record);
    try {
      await this.client.send(
        new PutItemCommand({
          TableName: this.table,
          Item: item,
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) throw new OAuthStateConflictError();
      throw error;
    }
  }

  async consumeState(state: string, now: Date = new Date()): Promise<OAuthStateRecord | undefined> {
    if (!isOAuthState(state)) return undefined;
    try {
      const { Attributes } = await this.client.send(
        new DeleteItemCommand({
          TableName: this.table,
          Key: oauthStateKey(state),
          ConditionExpression: 'attribute_exists(pk)',
          ReturnValues: 'ALL_OLD',
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
      if (!Attributes) return undefined;
      const record = decodeOAuthStateItem(Attributes);
      if (new Date(`${record.expiresAt.slice(0, 23)}Z`).getTime() <= now.getTime()) return undefined;
      return record;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return undefined;
      throw error;
    }
  }
}
