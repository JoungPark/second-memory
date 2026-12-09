import { DynamoDBClient, GetItemCommand, type TransactWriteItem } from '@aws-sdk/client-dynamodb';
import type { ChargeCreditRequest, RequestContext } from '@second-memory/shared-types';
import { writeTransaction } from '../database/dynamo-transactions';
import { balanceKey, chargeKey, creditField, creditKey, decodeAudit, decodeBalance } from './credit-items';
import type { AuditRecord, CreditCounts } from './credit-items';

export class DynamoCreditsStore {
  constructor(
    private readonly client: DynamoDBClient,
    private readonly table: string,
  ) {}

  private async get(Key: ReturnType<typeof creditKey>) {
    const { Item } = await this.client.send(new GetItemCommand({ TableName: this.table, Key, ConsistentRead: true }), {
      abortSignal: AbortSignal.timeout(2_000),
    });
    return Item;
  }

  async ownsAccount(account: RequestContext): Promise<boolean> {
    return (await this.get(creditKey(account, 'PROFILE')))?.tenantId?.S === account.tenantId;
  }

  async readBalance(account: RequestContext, day: string): Promise<CreditCounts | undefined> {
    const item = await this.get(balanceKey(account, day));
    if (!item) return undefined;
    if (item.tenantId?.S !== account.tenantId) throw new Error('Credit balance owner mismatch');
    return decodeBalance(item);
  }

  async readCharge(account: RequestContext, chargeId: string): Promise<AuditRecord | undefined> {
    const item = await this.get(chargeKey(account, chargeId));
    if (!item) return undefined;
    if (item.tenantId?.S !== account.tenantId) throw new Error('Credit audit owner mismatch');
    return decodeAudit(item);
  }

  async debit(
    account: RequestContext,
    request: ChargeCreditRequest,
    creditDay: string,
    chargedAt: string,
    defaults: CreditCounts,
    balanceExists: boolean,
  ): Promise<void> {
    const field = creditField(request.kind);
    const counts = { ...defaults, [field]: defaults[field] - 1 };
    const key = balanceKey(account, creditDay);
    const tenant = { S: account.tenantId };
    const balanceWrite: TransactWriteItem = balanceExists
      ? {
          Update: {
            TableName: this.table,
            Key: key,
            ConditionExpression: 'tenantId = :tenant AND #remaining >= :one',
            UpdateExpression: 'SET #remaining = #remaining - :one',
            ExpressionAttributeNames: { '#remaining': field },
            ExpressionAttributeValues: { ':tenant': tenant, ':one': { N: '1' } },
          },
        }
      : {
          Put: {
            TableName: this.table,
            Item: {
              ...key,
              tenantId: tenant,
              noteRemaining: { N: String(counts.noteRemaining) },
              askRemaining: { N: String(counts.askRemaining) },
            },
            ConditionExpression: 'attribute_not_exists(pk)',
          },
        };

    const auditWrite: TransactWriteItem = {
      Put: {
        TableName: this.table,
        Item: {
          ...chargeKey(account, request.chargeId),
          tenantId: tenant,
          kind: { S: request.kind },
          creditDay: { S: creditDay },
          chargedAt: { S: chargedAt },
          netCredits: { N: '1' },
        },
        ConditionExpression: 'attribute_not_exists(pk)',
      },
    };
    await writeTransaction(this.client, [balanceWrite, auditWrite]);
  }

  async refund(account: RequestContext, chargeId: string, charge: AuditRecord, refundedAt: string): Promise<void> {
    const tenant = { S: account.tenantId };
    await writeTransaction(this.client, [
      {
        Update: {
          TableName: this.table,
          Key: balanceKey(account, charge.creditDay),
          ConditionExpression: 'tenantId = :tenant AND attribute_exists(#remaining)',
          UpdateExpression: 'SET #remaining = #remaining + :one',
          ExpressionAttributeNames: { '#remaining': creditField(charge.kind) },
          ExpressionAttributeValues: { ':tenant': tenant, ':one': { N: '1' } },
        },
      },
      {
        Update: {
          TableName: this.table,
          Key: chargeKey(account, chargeId),
          ConditionExpression: 'tenantId = :tenant AND netCredits = :one',
          UpdateExpression: 'SET netCredits = :zero, refundedAt = :refunded',
          ExpressionAttributeValues: {
            ':tenant': tenant,
            ':one': { N: '1' },
            ':zero': { N: '0' },
            ':refunded': { S: refundedAt },
          },
        },
      },
    ]);
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }
}
