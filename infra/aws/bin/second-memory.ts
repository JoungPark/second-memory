import { App } from 'aws-cdk-lib';
import { resolve } from 'node:path';
import { MemoryServiceStack } from '../lib/memory-service-stack';
import { AskServiceStack } from '../lib/ask-service-stack';
import { IntegrationsServiceStack } from '../lib/integrations-service-stack';
import { McpServiceStack } from '../lib/mcp-service-stack';
import { OAuthServiceStack } from '../lib/oauth-service-stack';
import { UserServiceStack } from '../lib/user-service-stack';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required. See infra/aws/.env.example.`);
  }
  return value;
}

function requiredProviderUrl(name: string): string {
  const url = URL.parse(required(name));
  if (url?.protocol !== 'https:' || url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error(`${name} must be an HTTPS provider URL without credentials, a query, or a fragment`);
  }
  return url.href.replace(/\/$/, '');
}

function requiredHttpsUrl(name: string): string {
  const value = required(name);
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(value)) {
    throw new Error(`${name} must be an HTTPS URL without credentials, a query, or a fragment`);
  }
  return url.href.replace(/\/$/, '');
}

function requiredHttpsOrigin(name: string): string {
  const value = required(name);
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.origin !== value) {
    throw new Error(`${name} must be an exact HTTPS origin without a path, query, or fragment`);
  }
  return url.origin;
}

function requiredMcpResourceUrl(name: string): string {
  const value = required(name);
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/mcp' ||
    url.search ||
    url.hash ||
    `${url.origin}${url.pathname}` !== value
  ) {
    throw new Error(`${name} must be an exact HTTPS URL with the /mcp path and no trailing slash, query, or fragment`);
  }
  return value;
}

function requiredSsmParameterName(name: string): string {
  const value = required(name);
  if (!/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(value)) {
    throw new Error(`${name} must be an absolute SSM parameter path without a version selector`);
  }
  return value;
}

function optionalInteger(name: string, fallback: string, minimum: number): string {
  const value = process.env[name]?.trim() || fallback;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum) {
    throw new Error(`${name} must be ${minimum === 0 ? 'a non-negative' : 'a positive'} integer`);
  }
  return value;
}

const env = { account: required('AWS_ACCOUNT'), region: required('AWS_REGION') };
const alarmTopicArn = process.env.ALARM_TOPIC_ARN?.trim();
const corsOrigins = required('CORS_ORIGINS')
  .split(',')
  .map((origin) => origin.trim());
for (const origin of corsOrigins) {
  if (!URL.canParse(origin) || new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin) {
    throw new Error('CORS_ORIGINS must contain exact HTTPS origins');
  }
}

const databaseUrlParameterName = requiredSsmParameterName('DATABASE_URL_PARAMETER_NAME');
const embeddingBaseUrl = requiredProviderUrl('EMBEDDING_BASE_URL');
const embeddingModel = required('EMBEDDING_MODEL');
const embeddingApiKeyParameterName = requiredSsmParameterName('EMBEDDING_API_KEY_PARAMETER_NAME');
const chatBaseUrl = requiredProviderUrl('ASK_OPENAI_BASE_URL');
const chatModel = required('ASK_OPENAI_MODEL');
const chatKeyParameterName = requiredSsmParameterName('ASK_OPENAI_API_KEY_PARAMETER_NAME');
const googleClientSecretParameterName = requiredSsmParameterName('GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME');
const llmBaseUrl = requiredProviderUrl('INTEGRATION_LLM_BASE_URL');
const llmModel = required('INTEGRATION_LLM_MODEL');
const llmApiKeyParameterName = requiredSsmParameterName('INTEGRATION_LLM_API_KEY_PARAMETER_NAME');
const llmTimeoutMs = process.env.INTEGRATION_LLM_TIMEOUT_MS?.trim() || '25000';
if (!/^\d+$/.test(llmTimeoutMs) || !Number.isSafeInteger(Number(llmTimeoutMs)) || Number(llmTimeoutMs) <= 0) {
  throw new Error('INTEGRATION_LLM_TIMEOUT_MS must be a positive integer');
}
const calendarSyncPastDays = optionalInteger('CALENDAR_SYNC_PAST_DAYS', '90', 0);
const calendarSyncFutureDays = optionalInteger('CALENDAR_SYNC_FUTURE_DAYS', '180', 0);
const calendarSyncBatchLimit = optionalInteger('CALENDAR_SYNC_BATCH_LIMIT', '25', 1);
const oauthIssuerUrl = requiredHttpsOrigin('OAUTH_ISSUER_URL');
const mcpResourceUrl = requiredMcpResourceUrl('MCP_RESOURCE_URL');
const oauthConsentUrl = requiredHttpsUrl('OAUTH_CONSENT_URL');
const googleClientId = required('GOOGLE_OAUTH_CLIENT_ID');
const googleRedirectUri = requiredHttpsUrl('GOOGLE_OAUTH_REDIRECT_URI');
if (new URL(googleRedirectUri).pathname !== '/v1/connections/google/callback') {
  throw new Error('GOOGLE_OAUTH_REDIRECT_URI must use the /v1/connections/google/callback path');
}
const webConnectionsReturnUrl = requiredHttpsUrl('WEB_CONNECTIONS_RETURN_URL');
const firebaseProjectId = required('FIREBASE_PROJECT_ID');
if (
  new Set([
    databaseUrlParameterName,
    embeddingApiKeyParameterName,
    chatKeyParameterName,
    googleClientSecretParameterName,
    llmApiKeyParameterName,
  ]).size !== 5
) {
  throw new Error(
    'Database, embedding, chat, Google OAuth, and integration LLM credentials require distinct SSM parameters',
  );
}

const app = new App();

const user = new UserServiceStack(app, 'SecondMemoryUserService', {
  env,
  artifactPath: resolve(process.env.USER_ARTIFACT_PATH?.trim() || 'dist/assets/user-service.zip'),
  firebaseProjectId,
  corsOrigins,
  noteDailyCreditLimit: process.env.NOTE_DAILY_CREDIT_LIMIT?.trim() || '100',
  askDailyCreditLimit: process.env.ASK_DAILY_CREDIT_LIMIT?.trim() || '10',
  alarmTopicArn,
});

// The managed ZIP publisher resolves environment variables before CDK links cross-stack resource attributes.
user.exportValue(user.legacyInternalUrl, { name: `${user.stackName}:UserServiceUrl` });
user.exportValue(user.legacyInternalEndpointArn, { name: `${user.stackName}:UserServiceEndpointArn` });
const internalUserServiceUrl = user.exportValue(user.internalUrl, {
  name: `${user.stackName}:InternalUserServiceUrl`,
});
const internalUserServiceEndpointArn = user.exportValue(user.internalEndpointArn, {
  name: `${user.stackName}:InternalUserServiceEndpointArn`,
});

const oauth = new OAuthServiceStack(app, 'SecondMemoryOAuthService', {
  env,
  artifactPath: resolve(process.env.OAUTH_ARTIFACT_PATH?.trim() || 'dist/assets/oauth-service.zip'),
  corsOrigins,
  issuerUrl: oauthIssuerUrl,
  mcpResourceUrl,
  consentUrl: oauthConsentUrl,
  internalUserServiceUrl,
  internalUserServiceEndpointArn,
  alarmTopicArn,
});
oauth.addStackDependency(user);
oauth.exportValue(oauth.publicUrl, { name: `${oauth.stackName}:OAuthServiceUrl` });
oauth.exportValue(oauth.internalUrl, { name: `${oauth.stackName}:OAuthInternalUrl` });
oauth.exportValue(oauth.internalEndpointArn, { name: `${oauth.stackName}:OAuthInternalEndpointArn` });
const internalOAuthServiceUrl = oauth.exportValue(oauth.internalUrl, {
  name: `${oauth.stackName}:InternalOAuthServiceUrl`,
});
const internalOAuthServiceEndpointArn = oauth.exportValue(oauth.internalEndpointArn, {
  name: `${oauth.stackName}:InternalOAuthServiceEndpointArn`,
});

const defaultMemoryArtifactPath = 'dist/assets/memory-service.zip';
const memory = new MemoryServiceStack(app, 'SecondMemoryMemoryService', {
  env,
  databaseUrlParameterName,
  embeddingApiKeyParameterName,
  ssmParameterKmsKeyArn: process.env.SSM_PARAMETER_KMS_KEY_ARN?.trim(),
  alarmTopicArn,
  artifactPath: resolve(process.env.MEMORY_ARTIFACT_PATH?.trim() || defaultMemoryArtifactPath),
  internalArtifactPath: resolve(process.env.INTERNAL_MEMORY_ARTIFACT_PATH?.trim() || defaultMemoryArtifactPath),
  internalUserServiceUrl,
  internalUserServiceEndpointArn,
  corsOrigins,
  embeddingBaseUrl,
  embeddingModel,
});
memory.addStackDependency(user);

const internalMemoryUrl = memory.exportValue(memory.internalUrl, {
  name: `${memory.stackName}:InternalMemoryServiceUrl`,
});
const internalMemoryEndpointArn = memory.exportValue(memory.internalEndpointArn, {
  name: `${memory.stackName}:InternalMemoryServiceEndpointArn`,
});

const ask = new AskServiceStack(app, 'SecondMemoryAskService', {
  env,
  artifactPath: resolve(process.env.ASK_ARTIFACT_PATH ?? 'dist/assets/ask-service.zip'),
  corsOrigins,
  internalMemoryUrl,
  internalMemoryEndpointArn,
  internalUserServiceUrl,
  internalUserServiceEndpointArn,
  chatBaseUrl,
  chatModel,
  chatKeyParameterName,
  chatKeyKmsKeyArn: process.env.ASK_SSM_PARAMETER_KMS_KEY_ARN?.trim(),
  alarmTopicArn,
});
ask.addStackDependency(memory);
ask.addStackDependency(user);

const integrations = new IntegrationsServiceStack(app, 'SecondMemoryIntegrations', {
  env,
  artifactPath: resolve(process.env.INTEGRATION_ARTIFACT_PATH?.trim() || 'dist/assets/integrations-service.zip'),
  corsOrigins,
  firebaseProjectId,
  googleClientId,
  googleClientSecretParameterName,
  googleClientSecretKmsKeyArn: process.env.INTEGRATION_SSM_PARAMETER_KMS_KEY_ARN?.trim(),
  googleRedirectUri,
  llmBaseUrl,
  llmModel,
  llmTimeoutMs,
  llmApiKeyParameterName,
  llmApiKeyKmsKeyArn: process.env.INTEGRATION_LLM_SSM_PARAMETER_KMS_KEY_ARN?.trim(),
  calendarSyncPastDays,
  calendarSyncFutureDays,
  calendarSyncBatchLimit,
  webConnectionsReturnUrl,
  internalUserServiceUrl,
  internalUserServiceEndpointArn,
  internalMemoryUrl,
  internalMemoryEndpointArn,
  alarmTopicArn,
});
integrations.addStackDependency(memory);
integrations.addStackDependency(user);

const mcp = new McpServiceStack(app, 'SecondMemoryMcpService', {
  env,
  artifactPath: resolve(process.env.MCP_ARTIFACT_PATH?.trim() || 'dist/assets/mcp-service.zip'),
  mcpResourceUrl,
  issuerUrl: oauthIssuerUrl,
  internalOAuthServiceUrl,
  internalOAuthServiceEndpointArn,
  internalMemoryUrl,
  internalMemoryEndpointArn,
  alarmTopicArn,
});
mcp.addStackDependency(oauth);
mcp.addStackDependency(memory);
