import type { TransactWriteItem } from '@aws-sdk/client-dynamodb';
import { itemFields, type IdentityItem } from './identity-item';

export const itemAbsent = { ConditionExpression: 'attribute_not_exists(pk)' };

export function checkMatchingItem(TableName: string, item: IdentityItem): TransactWriteItem {
  const ExpressionAttributeNames: Record<string, string> = {};
  const ExpressionAttributeValues: Record<string, { S: string }> = {};
  const conditions = itemFields(item).map((field, index) => {
    const name = `#name${index}`;
    ExpressionAttributeNames[name] = field;
    const value = item[field];
    if (!value) return `attribute_not_exists(${name})`;
    const alias = `:value${index}`;
    ExpressionAttributeValues[alias] = value;
    return `${name} = ${alias}`;
  });
  return {
    ConditionCheck: {
      TableName,
      Key: { pk: item.pk, sk: item.sk },
      ConditionExpression: conditions.join(' AND '),
      ExpressionAttributeNames,
      ExpressionAttributeValues,
    },
  };
}
