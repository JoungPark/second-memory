import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { GOOGLE_INTEGRATIONS, type GoogleIntegration } from '@second-memory/shared-types';

export type Item = Record<string, AttributeValue>;

export const CONNECTION_PROVIDERS = ['google'] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

export const CONNECTION_STATUSES = ['active', 'needs_reauth', 'revoked'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const OAUTH_STATE_KINDS = ['link', 'reconnect'] as const;
export type OAuthStateKind = (typeof OAUTH_STATE_KINDS)[number];

export const STATE_SORT_KEY = 'STATE';

export interface ConnectionRecord {
  connectionId: string;
  userId: string;
  provider: ConnectionProvider;
  providerAccountId: string;
  email: string;
  scopes: string[];
  refreshTokenCiphertext: string;
  refreshTokenKeyId: string;
  status: ConnectionStatus;
  linkedAt: string;
  updatedAt: string;
}

export interface GoogleLinkRecord {
  userId: string;
  providerAccountId: string;
  connectionId: string;
}

export interface OAuthStateRecord {
  state: string;
  userId: string;
  tenantId: string;
  kind: OAuthStateKind;
  integration: GoogleIntegration;
  requestedScopes: string[];
  connectionId?: string;
  codeVerifier: string;
  expiresAt: string;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const PROVIDER_ACCOUNT_ID = /^[A-Za-z0-9._-]{1,255}$/;
const OAUTH_STATE = /^[A-Za-z0-9_-]{1,256}$/;
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{1,512}$/;

function invalidItem(): never {
  throw new Error('Invalid DynamoDB integration item');
}

function uuid(value: string): string {
  if (!UUID.test(value)) invalidItem();
  return value;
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

function instant(value: string): string {
  if (!INSTANT.test(value)) invalidItem();
  const milliseconds = new Date(`${value.slice(0, 23)}Z`).getTime();
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 23) !== value.slice(0, 23)) {
    invalidItem();
  }
  return value;
}

function parseInstant(value: string, field: string): string {
  if (!INSTANT.test(value)) throw new Error(`${field} must be an ISO-8601 instant with microseconds`);
  const milliseconds = new Date(`${value.slice(0, 23)}Z`).getTime();
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 23) !== value.slice(0, 23)) {
    throw new Error(`${field} must be a valid instant`);
  }
  return value;
}

function providerAccountId(value: string): string {
  if (!PROVIDER_ACCOUNT_ID.test(value)) invalidItem();
  return value;
}

function oauthState(value: string): string {
  if (!OAUTH_STATE.test(value)) invalidItem();
  return value;
}

function codeVerifier(value: string): string {
  if (!CODE_VERIFIER.test(value)) invalidItem();
  return value;
}

function provider(value: string): ConnectionProvider {
  if (!CONNECTION_PROVIDERS.includes(value as ConnectionProvider)) invalidItem();
  return value as ConnectionProvider;
}

function status(value: string): ConnectionStatus {
  if (!CONNECTION_STATUSES.includes(value as ConnectionStatus)) invalidItem();
  return value as ConnectionStatus;
}

function stateKind(value: string): OAuthStateKind {
  if (!OAUTH_STATE_KINDS.includes(value as OAuthStateKind)) invalidItem();
  return value as OAuthStateKind;
}

function stringList(item: Item, field: string): string[] {
  const attribute = item[field];
  if (!attribute || !Array.isArray(attribute.L)) invalidItem();
  const values = attribute.L.map((entry) => {
    if (typeof entry.S !== 'string' || !entry.S || entry.S.length > 256) invalidItem();
    return entry.S;
  });
  if (values.length > 100) invalidItem();
  return values;
}

function scopes(item: Item): string[] {
  return stringList(item, 'scopes');
}

function googleIntegration(value: string): GoogleIntegration {
  if (!GOOGLE_INTEGRATIONS.includes(value as GoogleIntegration)) invalidItem();
  return value as GoogleIntegration;
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function isOAuthState(value: string): boolean {
  return OAUTH_STATE.test(value);
}

export function toInstant(date: Date = new Date()): string {
  return date.toISOString().replace(/Z$/, '000Z');
}

function connectionPartitionKey(userId: string): string {
  return `USER#${uuid(userId)}`;
}

function connectionSortKey(connectionId: string): string {
  return `CONNECTION#${uuid(connectionId)}`;
}

export function connectionKey(userId: string, connectionId: string): Item {
  return {
    pk: { S: connectionPartitionKey(userId) },
    sk: { S: connectionSortKey(connectionId) },
  };
}

export function googleLinkKey(userId: string, providerAccountIdValue: string): Item {
  return {
    pk: { S: connectionPartitionKey(userId) },
    sk: { S: `GOOGLE#${providerAccountId(providerAccountIdValue)}` },
  };
}

export function oauthStateKey(state: string): Item {
  return {
    pk: { S: `STATE#${oauthState(state)}` },
    sk: { S: STATE_SORT_KEY },
  };
}

function validateConnectionRecord(record: ConnectionRecord): ConnectionRecord {
  uuid(record.userId);
  uuid(record.connectionId);
  provider(record.provider);
  providerAccountId(record.providerAccountId);
  if (!record.email || record.email.length > 320) invalidItem();
  if (!Array.isArray(record.scopes) || record.scopes.some((scope) => !scope || scope.length > 256)) invalidItem();
  if (!record.refreshTokenCiphertext) invalidItem();
  if (!record.refreshTokenKeyId) invalidItem();
  status(record.status);
  instant(record.linkedAt);
  instant(record.updatedAt);
  return record;
}

export function encodeConnectionItem(record: ConnectionRecord): Item {
  const validated = validateConnectionRecord(record);
  return {
    ...connectionKey(validated.userId, validated.connectionId),
    provider: { S: validated.provider },
    providerAccountId: { S: validated.providerAccountId },
    email: { S: validated.email },
    scopes: { L: validated.scopes.map((scope) => ({ S: scope })) },
    refreshTokenCiphertext: { S: validated.refreshTokenCiphertext },
    refreshTokenKeyId: { S: validated.refreshTokenKeyId },
    status: { S: validated.status },
    linkedAt: { S: validated.linkedAt },
    updatedAt: { S: validated.updatedAt },
  };
}

export function decodeConnectionItem(item: Item): ConnectionRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('USER#') || !sk.startsWith('CONNECTION#')) invalidItem();
  const userId = uuid(pk.slice('USER#'.length));
  const connectionId = uuid(sk.slice('CONNECTION#'.length));
  const record: ConnectionRecord = {
    connectionId,
    userId,
    provider: provider(requiredString(item, 'provider')),
    providerAccountId: providerAccountId(requiredString(item, 'providerAccountId')),
    email: requiredString(item, 'email'),
    scopes: scopes(item),
    refreshTokenCiphertext: requiredString(item, 'refreshTokenCiphertext'),
    refreshTokenKeyId: requiredString(item, 'refreshTokenKeyId'),
    status: status(requiredString(item, 'status')),
    linkedAt: instant(requiredString(item, 'linkedAt')),
    updatedAt: instant(requiredString(item, 'updatedAt')),
  };
  if (record.email.length > 320) invalidItem();
  return record;
}

export function encodeGoogleLinkItem(record: GoogleLinkRecord): Item {
  return {
    ...googleLinkKey(record.userId, record.providerAccountId),
    connectionId: { S: uuid(record.connectionId) },
  };
}

export function decodeGoogleLinkItem(item: Item): GoogleLinkRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('USER#') || !sk.startsWith('GOOGLE#')) invalidItem();
  const userId = uuid(pk.slice('USER#'.length));
  const accountId = providerAccountId(sk.slice('GOOGLE#'.length));
  return {
    userId,
    providerAccountId: accountId,
    connectionId: uuid(requiredString(item, 'connectionId')),
  };
}

export function encodeOAuthStateItem(record: OAuthStateRecord): Item {
  const state = oauthState(record.state);
  const userId = uuid(record.userId);
  const tenantId = uuid(record.tenantId);
  const kind = stateKind(record.kind);
  const integration = googleIntegration(record.integration);
  const verifier = codeVerifier(record.codeVerifier);
  const expiresAt = parseInstant(record.expiresAt, 'expiresAt');
  if (record.connectionId !== undefined) uuid(record.connectionId);
  if (
    !Array.isArray(record.requestedScopes) ||
    record.requestedScopes.length === 0 ||
    record.requestedScopes.length > 100 ||
    record.requestedScopes.some((scope) => typeof scope !== 'string' || !scope || scope.length > 256)
  ) {
    invalidItem();
  }
  const expiresMilliseconds = new Date(`${expiresAt.slice(0, 23)}Z`).getTime();
  return {
    ...oauthStateKey(state),
    userId: { S: userId },
    tenantId: { S: tenantId },
    kind: { S: kind },
    integration: { S: integration },
    requestedScopes: { L: record.requestedScopes.map((scope) => ({ S: scope })) },
    ...(record.connectionId === undefined ? {} : { connectionId: { S: record.connectionId } }),
    codeVerifier: { S: verifier },
    expiresAt: { S: expiresAt },
    ttl: { N: String(Math.ceil(expiresMilliseconds / 1000)) },
  };
}

export function decodeOAuthStateItem(item: Item): OAuthStateRecord {
  const pk = requiredString(item, 'pk');
  const sk = requiredString(item, 'sk');
  if (!pk.startsWith('STATE#') || sk !== STATE_SORT_KEY) invalidItem();
  const state = oauthState(pk.slice('STATE#'.length));
  const connectionId = optionalString(item, 'connectionId');
  const requestedScopes = stringList(item, 'requestedScopes');
  if (requestedScopes.length === 0) invalidItem();
  return {
    state,
    userId: uuid(requiredString(item, 'userId')),
    tenantId: uuid(requiredString(item, 'tenantId')),
    kind: stateKind(requiredString(item, 'kind')),
    integration: googleIntegration(requiredString(item, 'integration')),
    requestedScopes,
    ...(connectionId === undefined ? {} : { connectionId: uuid(connectionId) }),
    codeVerifier: codeVerifier(requiredString(item, 'codeVerifier')),
    expiresAt: instant(requiredString(item, 'expiresAt')),
  };
}
