export const DEFAULT_INTEGRATION_LLM_MODEL = 'gpt-6-luna';

export default () => {
  const lambdaWeb = process.env.AWS_LAMBDA_HTTP_ENDPOINT !== undefined;
  return {
    port: parseInt(process.env.PORT ?? '3004', 10),
    cors: {
      origins: (process.env.CORS_ORIGINS ?? 'https://localhost:3000,http://localhost:3000,http://127.0.0.1:3000')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    },
    lambdaWeb,
    userServiceUrl: process.env.INTERNAL_USER_SERVICE_URL?.trim() || (lambdaWeb ? undefined : 'http://127.0.0.1:3003'),
    memoryServiceUrl: process.env.INTERNAL_MEMORY_SERVICE_URL?.trim() || 'http://localhost:3001',
    awsRegion: process.env.AWS_REGION,
    integrations: {
      tableName: process.env.INTEGRATION_DATA_TABLE_NAME,
      googleTokenKmsKeyArn: process.env.GOOGLE_TOKEN_KMS_KEY_ARN,
    },
    google: {
      clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirectUri: process.env.GOOGLE_OAUTH_REDIRECT_URI,
    },
    web: {
      connectionsReturnUrl: process.env.WEB_CONNECTIONS_RETURN_URL,
    },
    llm: {
      baseUrl: process.env.INTEGRATION_LLM_BASE_URL ?? 'https://api.openai.com/v1',
      apiKey: process.env.INTEGRATION_LLM_API_KEY ?? '',
      model: process.env.INTEGRATION_LLM_MODEL ?? DEFAULT_INTEGRATION_LLM_MODEL,
      timeoutMs: parseInt(process.env.INTEGRATION_LLM_TIMEOUT_MS ?? '25000', 10),
    },
    gmailSync: {
      batchLimit: parseInt(process.env.GMAIL_SYNC_BATCH_LIMIT ?? '5', 10),
    },
    calendarSync: {
      pastDays: parseInt(process.env.CALENDAR_SYNC_PAST_DAYS ?? '90', 10),
      futureDays: parseInt(process.env.CALENDAR_SYNC_FUTURE_DAYS ?? '180', 10),
      batchLimit: parseInt(process.env.CALENDAR_SYNC_BATCH_LIMIT ?? '25', 10),
    },
  };
};
