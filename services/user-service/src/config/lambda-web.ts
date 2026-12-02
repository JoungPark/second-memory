export function readLambdaWebAddress(endpoint: string): {
  host: string;
  port: number;
} {
  const match = /^(\[[0-9a-f:.]+\]|[\w.-]+):(\d+)$/i.exec(endpoint);
  const port = Number(match?.[2]);
  if (!match || port < 1 || port > 65_535) {
    throw new Error('AWS_LAMBDA_HTTP_ENDPOINT must contain a valid host and port');
  }

  return { host: match[1].replace(/^\[|\]$/g, ''), port };
}
