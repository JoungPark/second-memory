export const DEFAULT_OAUTH_PORT = 3005;
export const DEFAULT_LOCAL_OAUTH_DATA_TABLE_NAME = 'local-oauth-data';
export const DEFAULT_LOCAL_USER_SERVICE_URL = 'http://127.0.0.1:3003';
export const DEFAULT_LOCAL_OAUTH_ISSUER_URL = 'http://127.0.0.1:3005';
export const DEFAULT_LOCAL_MCP_RESOURCE_URL = 'http://127.0.0.1:3006/mcp';
export const DEFAULT_LOCAL_CONSENT_URL = 'https://localhost:3000/oauth/consent';
export const DEFAULT_LOCAL_CORS_ORIGINS = 'https://localhost:3000,http://localhost:3000,http://127.0.0.1:3000';

export default () => {
  const lambdaWeb = process.env.AWS_LAMBDA_HTTP_ENDPOINT !== undefined;
  return {
    port: parseInt(process.env.PORT ?? String(DEFAULT_OAUTH_PORT), 10),
    lambdaWeb,
    awsRegion: process.env.AWS_REGION,
    userServiceUrl:
      process.env.INTERNAL_USER_SERVICE_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_USER_SERVICE_URL),
    cors: {
      origins: (process.env.CORS_ORIGINS ?? DEFAULT_LOCAL_CORS_ORIGINS)
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    },
    oauth: {
      tableName:
        process.env.OAUTH_DATA_TABLE_NAME?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_OAUTH_DATA_TABLE_NAME),
      issuerUrl: process.env.OAUTH_ISSUER_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_OAUTH_ISSUER_URL),
      mcpResourceUrl: process.env.MCP_RESOURCE_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_MCP_RESOURCE_URL),
      consentUrl: process.env.OAUTH_CONSENT_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_CONSENT_URL),
    },
  };
};
