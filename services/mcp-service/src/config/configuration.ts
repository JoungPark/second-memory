export const DEFAULT_MCP_PORT = 3006;
export const DEFAULT_LOCAL_MCP_RESOURCE_URL = 'http://127.0.0.1:3006/mcp';
export const DEFAULT_LOCAL_OAUTH_ISSUER_URL = 'http://127.0.0.1:3005';
export const DEFAULT_LOCAL_OAUTH_SERVICE_URL = 'http://127.0.0.1:3005';
export const DEFAULT_LOCAL_MEMORY_SERVICE_URL = 'http://127.0.0.1:3001';

export default () => {
  const lambdaWeb = process.env.AWS_LAMBDA_HTTP_ENDPOINT !== undefined;
  return {
    port: parseInt(process.env.PORT ?? String(DEFAULT_MCP_PORT), 10),
    lambdaWeb,
    awsRegion: process.env.AWS_REGION,
    mcp: {
      resourceUrl: process.env.MCP_RESOURCE_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_MCP_RESOURCE_URL),
      issuerUrl: process.env.OAUTH_ISSUER_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_OAUTH_ISSUER_URL),
      oauthServiceUrl:
        process.env.INTERNAL_OAUTH_SERVICE_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_OAUTH_SERVICE_URL),
      memoryServiceUrl:
        process.env.INTERNAL_MEMORY_SERVICE_URL?.trim() || (lambdaWeb ? undefined : DEFAULT_LOCAL_MEMORY_SERVICE_URL),
    },
  };
};
