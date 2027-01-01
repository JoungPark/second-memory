export const DEFAULT_CHAT_MODEL = 'gpt-6-luna';

export default () => ({
  port: parseInt(process.env.PORT ?? '3002', 10),
  cors: {
    origins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  },
  memoryServiceUrl: process.env.INTERNAL_MEMORY_SERVICE_URL ?? 'http://localhost:3001',
  userServiceUrl:
    process.env.INTERNAL_USER_SERVICE_URL?.trim() ||
    (process.env.AWS_LAMBDA_HTTP_ENDPOINT === undefined ? 'http://127.0.0.1:3003' : undefined),
  awsRegion: process.env.AWS_REGION,
  lambdaWeb: process.env.AWS_LAMBDA_HTTP_ENDPOINT !== undefined,
  llm: {
    baseUrl: process.env.ASK_OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: process.env.ASK_OPENAI_API_KEY ?? '',
    model: process.env.ASK_OPENAI_MODEL ?? DEFAULT_CHAT_MODEL,
  },
  session: {
    tableName: process.env.ASK_SESSION_TABLE_NAME,
    ttlMs: parseInt(process.env.SESSION_TTL_MS ?? '3600000', 10),
    cleanupIntervalMs: parseInt(process.env.SESSION_CLEANUP_INTERVAL_MS ?? '300000', 10),
  },
  confidenceThreshold: parseFloat(process.env.CONFIDENCE_THRESHOLD ?? '0.35'),
});
