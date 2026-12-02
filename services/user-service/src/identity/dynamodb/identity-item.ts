import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import type { AccountRecord, IdentityRecord, TenantRecord } from '../identity-record';

type Item = Record<string, AttributeValue>;
export type IdentityKey = { pk: { S: string }; sk: { S: string } };
export type IdentityItem = IdentityKey & Record<string, { S: string }>;
type UserProfile = Omit<AccountRecord, 'firebaseUid'>;
type FirebaseLookup = Pick<AccountRecord, 'firebaseUid' | 'userId'>;

export const firebaseKey = (uid: string): IdentityKey => ({ pk: { S: `FIREBASE#${uid}` }, sk: { S: 'IDENTITY' } });
export const userKey = (id: string): IdentityKey => ({ pk: { S: `USER#${id}` }, sk: { S: 'PROFILE' } });
export const tenantKey = (id: string): IdentityKey => ({ pk: { S: `TENANT#${id}` }, sk: { S: 'PROFILE' } });

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function invalidItem(): never {
  throw new Error('Invalid DynamoDB identity item');
}

function requiredString(item: Item, field: string): string {
  const value = item[field]?.S;
  if (!value) invalidItem();
  return value;
}

function optionalString(item: Item, field: string): string | undefined {
  const attribute = item[field];
  if (attribute === undefined) return undefined;
  if (typeof attribute.S !== 'string') invalidItem();
  return attribute.S;
}

function uuid(value: string): string {
  if (!UUID.test(value)) invalidItem();
  return value;
}

function createdAt(value: string): string {
  if (!INSTANT.test(value)) invalidItem();
  const instant = new Date(`${value.slice(0, 23)}Z`);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 23) !== value.slice(0, 23)) invalidItem();
  return value;
}

export type DecodedIdentityItem =
  | { kind: 'lookup'; value: FirebaseLookup }
  | { kind: 'user'; value: UserProfile }
  | { kind: 'tenant'; value: TenantRecord };

export function decodeIdentityItem(item: Item): DecodedIdentityItem {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (pk.startsWith('FIREBASE#') && pk.length > 'FIREBASE#'.length && sk === 'IDENTITY') {
    return {
      kind: 'lookup',
      value: { firebaseUid: pk.slice('FIREBASE#'.length), userId: uuid(requiredString(item, 'userId')) },
    };
  }
  if (pk.startsWith('USER#') && sk === 'PROFILE') {
    return {
      kind: 'user',
      value: {
        userId: uuid(pk.slice('USER#'.length)),
        tenantId: uuid(requiredString(item, 'tenantId')),
        email: optionalString(item, 'email'),
        createdAt: createdAt(requiredString(item, 'createdAt')),
      },
    };
  }
  if (pk.startsWith('TENANT#') && sk === 'PROFILE') {
    return {
      kind: 'tenant',
      value: {
        tenantId: uuid(pk.slice('TENANT#'.length)),
        name: optionalString(item, 'name'),
        createdAt: createdAt(requiredString(item, 'createdAt')),
      },
    };
  }
  return invalidItem();
}

export function tenantItem(tenant: TenantRecord): IdentityItem {
  return {
    ...tenantKey(uuid(tenant.tenantId)),
    createdAt: { S: createdAt(tenant.createdAt) },
    ...(tenant.name === undefined ? {} : { name: { S: tenant.name } }),
  };
}

export function identityItems({ account, tenant }: IdentityRecord): IdentityItem[] {
  if (!account.firebaseUid || account.tenantId !== tenant.tenantId) invalidItem();
  return [
    { ...firebaseKey(account.firebaseUid), userId: { S: uuid(account.userId) } },
    {
      ...userKey(account.userId),
      tenantId: { S: uuid(account.tenantId) },
      createdAt: { S: createdAt(account.createdAt) },
      ...(account.email === undefined ? {} : { email: { S: account.email } }),
    },
    tenantItem(tenant),
  ];
}

export function itemFields(item: IdentityItem): string[] {
  const fields = Object.keys(item);
  if (item.pk.S.startsWith('USER#') && !item.email) fields.push('email');
  if (item.pk.S.startsWith('TENANT#') && !item.name) fields.push('name');
  return fields;
}
