import { randomUUID } from 'node:crypto';
import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  TransactWriteItemsCommand,
  TransactionCanceledException,
  UpdateItemCommand,
  type AttributeValue,
  type TransactWriteItem,
} from '@aws-sdk/client-dynamodb';
import { canonicalScopes } from '../shared/oauth.constants';
import {
  accessTokenKey,
  activeGrantKey,
  authorizationCodeKey,
  dcrClientKey,
  dcrRateKey,
  decodeAccessToken,
  decodeAuthorizationCode,
  decodeDcrClient,
  decodeGrant,
  decodePendingRequest,
  decodeRefreshToken,
  encodeAccessToken,
  encodeActiveGrant,
  encodeAuthorizationCode,
  encodeDcrClient,
  encodeGrant,
  encodePendingRequest,
  encodeRefreshToken,
  grantKey,
  pendingRequestKey,
  refreshTokenKey,
} from './dynamo-oauth-items';
import type {
  AccessTokenRecord,
  AuthorizationCodeRecord,
  DcrClientRecord,
  GrantRecord,
  OAuthRepository,
  PendingAuthorizationRequest,
  RefreshTokenRecord,
  SaveAuthorizationTokensInput,
} from './oauth-repository';

type Key = Record<string, AttributeValue>;

export class DynamoOAuthRepository implements OAuthRepository {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  private async send<T>(command: unknown): Promise<T> {
    return (await this.client.send(command as never, {
      abortSignal: AbortSignal.timeout(2_000),
    })) as T;
  }

  private async get(key: Key): Promise<Record<string, AttributeValue> | undefined> {
    const result = await this.send<{ Item?: Record<string, AttributeValue> }>(
      new GetItemCommand({ TableName: this.table, Key: key, ConsistentRead: true }),
    );
    return result.Item;
  }

  private async deleteWithOld(key: Key): Promise<Record<string, AttributeValue> | undefined> {
    try {
      const result = await this.send<{ Attributes?: Record<string, AttributeValue> }>(
        new DeleteItemCommand({
          TableName: this.table,
          Key: key,
          ConditionExpression: 'attribute_exists(pk)',
          ReturnValues: 'ALL_OLD',
        }),
      );
      return result.Attributes;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return undefined;
      throw error;
    }
  }

  async putPendingRequest(request: PendingAuthorizationRequest): Promise<void> {
    await this.send(new PutItemCommand({ TableName: this.table, Item: encodePendingRequest(request) }));
  }

  async getPendingRequest(requestId: string): Promise<PendingAuthorizationRequest | undefined> {
    const item = await this.get(pendingRequestKey(requestId));
    return item ? decodePendingRequest(item) : undefined;
  }

  async consumePendingRequest(requestId: string): Promise<PendingAuthorizationRequest | undefined> {
    const item = await this.deleteWithOld(pendingRequestKey(requestId));
    return item ? decodePendingRequest(item) : undefined;
  }

  async putAuthorizationCode(codeHash: string, code: AuthorizationCodeRecord): Promise<void> {
    await this.send(
      new PutItemCommand({
        TableName: this.table,
        Item: { ...authorizationCodeKey(codeHash), ...encodeAuthorizationCode(code) },
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    );
  }

  async getAuthorizationCode(codeHash: string): Promise<AuthorizationCodeRecord | undefined> {
    const item = await this.get(authorizationCodeKey(codeHash));
    return item ? decodeAuthorizationCode(item) : undefined;
  }

  async consumeAuthorizationCode(codeHash: string): Promise<boolean> {
    return (await this.deleteWithOld(authorizationCodeKey(codeHash))) !== undefined;
  }

  async findActiveGrant(userId: string, clientId: string, resource: string): Promise<GrantRecord | undefined> {
    const claim = await this.get(activeGrantKey(userId, clientId, resource));
    const grantId = claim?.grantId?.S;
    if (!grantId) return undefined;
    const grant = await this.getGrant(userId, grantId);
    if (!grant || grant.status !== 'active' || grant.clientId !== clientId || grant.resource !== resource) {
      return undefined;
    }
    return grant;
  }

  async getGrant(userId: string, grantId: string): Promise<GrantRecord | undefined> {
    const item = await this.get(grantKey(userId, grantId));
    return item ? decodeGrant(item) : undefined;
  }

  async saveAuthorizationTokens(input: SaveAuthorizationTokensInput): Promise<boolean> {
    if (input.boundGrantId) {
      return this.updateGrantAndSaveTokens(input, input.boundGrantId);
    }
    const { grant } = input;
    const claimKey = activeGrantKey(grant.userId, grant.clientId, grant.resource);
    for (let attempt = 0; attempt < 3; attempt++) {
      const grantId = randomUUID();
      const record: GrantRecord = {
        grantId,
        userId: grant.userId,
        tenantId: grant.tenantId,
        clientId: grant.clientId,
        clientName: grant.clientName,
        resource: grant.resource,
        scopes: grant.scopes,
        status: 'active',
        createdAt: input.now,
        updatedAt: input.now,
        lastUsedAt: input.now,
      };
      try {
        await this.client.send(
          new TransactWriteItemsCommand({
            ClientRequestToken: randomUUID(),
            TransactItems: [
              {
                Put: {
                  TableName: this.table,
                  Item: encodeActiveGrant(grant.userId, grant.clientId, grant.resource, grantId),
                  ConditionExpression: 'attribute_not_exists(pk)',
                },
              },
              {
                Put: {
                  TableName: this.table,
                  Item: encodeGrant(record),
                  ConditionExpression: 'attribute_not_exists(pk)',
                },
              },
              {
                Put: {
                  TableName: this.table,
                  Item: {
                    ...accessTokenKey(input.access.hash),
                    ...encodeAccessToken({ ...input.access.record, grantId }),
                  },
                  ConditionExpression: 'attribute_not_exists(pk)',
                },
              },
              {
                Put: {
                  TableName: this.table,
                  Item: {
                    ...refreshTokenKey(input.refresh.hash),
                    ...encodeRefreshToken({ ...input.refresh.record, grantId }),
                  },
                  ConditionExpression: 'attribute_not_exists(pk)',
                },
              },
            ],
          }),
          { abortSignal: AbortSignal.timeout(2_000) },
        );
        return true;
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const claim = await this.get(claimKey);
        const existingGrantId = claim?.grantId?.S;
        if (!existingGrantId) return false;
        const existing = await this.getGrant(grant.userId, existingGrantId);
        if (
          existing &&
          existing.status === 'active' &&
          existing.clientId === grant.clientId &&
          existing.resource === grant.resource
        ) {
          return this.updateGrantAndSaveTokens(input, existingGrantId);
        }
        try {
          await this.send(
            new DeleteItemCommand({
              TableName: this.table,
              Key: claimKey,
              ConditionExpression: 'grantId = :grantId',
              ExpressionAttributeValues: { ':grantId': { S: existingGrantId } },
            }),
          );
        } catch (deleteError) {
          if (!(deleteError instanceof ConditionalCheckFailedException)) throw deleteError;
        }
      }
    }
    return false;
  }

  private async updateGrantAndSaveTokens(input: SaveAuthorizationTokensInput, grantId: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await this.getGrant(input.grant.userId, grantId);
      if (
        !existing ||
        existing.status !== 'active' ||
        existing.clientId !== input.grant.clientId ||
        existing.resource !== input.grant.resource
      ) {
        return false;
      }
      const scopes = canonicalScopes([...existing.scopes, ...input.grant.scopes]) ?? input.grant.scopes;
      try {
        await this.client.send(
          new TransactWriteItemsCommand({
            ClientRequestToken: randomUUID(),
            TransactItems: [
              {
                Put: {
                  TableName: this.table,
                  Item: {
                    ...accessTokenKey(input.access.hash),
                    ...encodeAccessToken({ ...input.access.record, grantId }),
                  },
                  ConditionExpression: 'attribute_not_exists(pk)',
                },
              },
              {
                Put: {
                  TableName: this.table,
                  Item: {
                    ...refreshTokenKey(input.refresh.hash),
                    ...encodeRefreshToken({ ...input.refresh.record, grantId }),
                  },
                  ConditionExpression: 'attribute_not_exists(pk)',
                },
              },
              {
                Update: {
                  TableName: this.table,
                  Key: grantKey(input.grant.userId, grantId),
                  ConditionExpression:
                    'attribute_exists(pk) AND #status = :active AND scopes = :existingScopes AND clientId = :clientId AND resource = :resource',
                  UpdateExpression:
                    'SET scopes = :scopes, clientName = :clientName, updatedAt = :now, lastUsedAt = :now',
                  ExpressionAttributeNames: { '#status': 'status' },
                  ExpressionAttributeValues: {
                    ':active': { S: 'active' },
                    ':existingScopes': { S: existing.scopes.join(' ') },
                    ':clientId': { S: input.grant.clientId },
                    ':resource': { S: input.grant.resource },
                    ':scopes': { S: scopes.join(' ') },
                    ':clientName': { S: input.grant.clientName },
                    ':now': { S: input.now },
                  },
                },
              },
            ],
          }),
          { abortSignal: AbortSignal.timeout(2_000) },
        );
        return true;
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
      }
    }
    return false;
  }

  async listGrants(userId: string): Promise<GrantRecord[]> {
    const grants: GrantRecord[] = [];
    let ExclusiveStartKey: Record<string, AttributeValue> | undefined;
    do {
      const result = await this.send<{
        Items?: Record<string, AttributeValue>[];
        LastEvaluatedKey?: Record<string, AttributeValue>;
      }>(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': { S: `USER#${userId}` },
            ':prefix': { S: 'OAUTHGRANT#' },
          },
          ConsistentRead: true,
          ExclusiveStartKey,
        }),
      );
      for (const item of result.Items ?? []) grants.push(decodeGrant(item));
      ExclusiveStartKey = result.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return grants;
  }

  async revokeGrant(userId: string, grantId: string, now: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const grant = await this.getGrant(userId, grantId);
      if (!grant) return false;
      const claimKey = activeGrantKey(userId, grant.clientId, grant.resource);
      const claim = await this.get(claimKey);
      const ownsClaim = claim?.grantId?.S === grantId;
      const transactItems: TransactWriteItem[] = [
        {
          Update: {
            TableName: this.table,
            Key: grantKey(userId, grantId),
            ConditionExpression: 'attribute_exists(pk)',
            UpdateExpression: 'SET #status = :revoked, revokedAt = :now, updatedAt = :now',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':revoked': { S: 'revoked' },
              ':now': { S: now },
            },
          },
        },
      ];
      if (ownsClaim) {
        transactItems.push({
          Delete: {
            TableName: this.table,
            Key: claimKey,
            ConditionExpression: 'grantId = :grantId',
            ExpressionAttributeValues: { ':grantId': { S: grantId } },
          },
        });
      }
      try {
        await this.client.send(
          new TransactWriteItemsCommand({
            ClientRequestToken: randomUUID(),
            TransactItems: transactItems,
          }),
          { abortSignal: AbortSignal.timeout(2_000) },
        );
        return true;
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
      }
    }
    return false;
  }

  async saveTokenPair(input: {
    access: { hash: string; record: AccessTokenRecord };
    refresh: { hash: string; record: RefreshTokenRecord };
    now: string;
  }): Promise<boolean> {
    try {
      await this.client.send(
        new TransactWriteItemsCommand({
          ClientRequestToken: randomUUID(),
          TransactItems: [
            {
              Put: {
                TableName: this.table,
                Item: {
                  ...accessTokenKey(input.access.hash),
                  ...encodeAccessToken(input.access.record),
                },
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Put: {
                TableName: this.table,
                Item: {
                  ...refreshTokenKey(input.refresh.hash),
                  ...encodeRefreshToken(input.refresh.record),
                },
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Update: {
                TableName: this.table,
                Key: grantKey(input.refresh.record.userId, input.refresh.record.grantId),
                ConditionExpression: 'attribute_exists(pk) AND #status = :active',
                UpdateExpression: 'SET lastUsedAt = :now',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':now': { S: input.now },
                  ':active': { S: 'active' },
                },
              },
            },
          ],
        }),
        { abortSignal: AbortSignal.timeout(2_000) },
      );
      return true;
    } catch (error) {
      if (
        error instanceof TransactionCanceledException &&
        error.CancellationReasons?.some((reason) => reason.Code === 'ConditionalCheckFailed')
      ) {
        return false;
      }
      throw error;
    }
  }

  async getAccessToken(tokenHash: string): Promise<AccessTokenRecord | undefined> {
    const item = await this.get(accessTokenKey(tokenHash));
    return item ? decodeAccessToken(item) : undefined;
  }

  async deleteAccessToken(tokenHash: string): Promise<boolean> {
    return (await this.deleteWithOld(accessTokenKey(tokenHash))) !== undefined;
  }

  async getRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | undefined> {
    const item = await this.get(refreshTokenKey(tokenHash));
    return item ? decodeRefreshToken(item) : undefined;
  }

  async rotateRefreshToken(tokenHash: string, now: string): Promise<boolean> {
    try {
      await this.send(
        new UpdateItemCommand({
          TableName: this.table,
          Key: refreshTokenKey(tokenHash),
          ConditionExpression: 'attribute_exists(pk) AND #status = :active',
          UpdateExpression: 'SET #status = :rotated, rotatedAt = :now',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':active': { S: 'active' },
            ':rotated': { S: 'rotated' },
            ':now': { S: now },
          },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async getDcrClient(clientId: string): Promise<DcrClientRecord | undefined> {
    const item = await this.get(dcrClientKey(clientId));
    return item ? decodeDcrClient(item) : undefined;
  }

  async putDcrClient(client: DcrClientRecord): Promise<void> {
    await this.send(
      new PutItemCommand({
        TableName: this.table,
        Item: encodeDcrClient(client),
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    );
  }

  async consumeDcrQuota(ipHash: string, nowMs: number, limit: number, windowSeconds: number): Promise<boolean> {
    const windowStart = Math.floor(nowMs / (windowSeconds * 1000)) * windowSeconds;
    const result = await this.send<{ Attributes?: Record<string, AttributeValue> }>(
      new UpdateItemCommand({
        TableName: this.table,
        Key: dcrRateKey(ipHash, windowStart),
        UpdateExpression: 'SET #ttl = :ttl ADD #count :one',
        ExpressionAttributeNames: { '#ttl': 'ttl', '#count': 'count' },
        ExpressionAttributeValues: {
          ':ttl': { N: String(windowStart + windowSeconds + 300) },
          ':one': { N: '1' },
        },
        ReturnValues: 'UPDATED_NEW',
      }),
    );
    const count = Number(result.Attributes?.count?.N);
    return Number.isSafeInteger(count) && count <= limit;
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }
}
