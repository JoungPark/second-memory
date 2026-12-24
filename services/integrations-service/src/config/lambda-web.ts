import { GetParametersCommand, SSMClient } from '@aws-sdk/client-ssm';

export function readLambdaWebAddress(endpoint: string) {
  const match = /^(\[[0-9a-f:.]+\]|[\w.-]+):(\d+)$/i.exec(endpoint);
  const port = Number(match?.[2]);
  if (!match || port < 1 || port > 65_535) {
    throw new Error('AWS_LAMBDA_HTTP_ENDPOINT must contain a valid host and port');
  }
  return { host: match[1].replace(/^\[|\]$/g, ''), port };
}

function requiredParameterName(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || !/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(value)) {
    throw new Error(`${name} must be an absolute SSM parameter path`);
  }
  return value;
}

export async function loadLambdaWebSecrets(): Promise<void> {
  const googleParameterName = requiredParameterName('GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME');
  const llmParameterName = requiredParameterName('INTEGRATION_LLM_API_KEY_PARAMETER_NAME');
  if (googleParameterName === llmParameterName) {
    throw new Error('Google OAuth and integration LLM credentials require distinct SSM parameters');
  }
  const client = new SSMClient({ maxAttempts: 1 });
  const signal = AbortSignal.timeout(3000);
  try {
    const response = await Promise.race([
      client.send(
        new GetParametersCommand({
          Names: [googleParameterName, llmParameterName],
          WithDecryption: true,
        }),
        { abortSignal: signal },
      ),
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
    ]);
    if (response.InvalidParameters?.length) throw new Error();
    const parameters = new Map(response.Parameters?.map((parameter) => [parameter.Name, parameter]));
    const googleSecret = parameters.get(googleParameterName);
    const llmApiKey = parameters.get(llmParameterName);
    if (googleSecret?.Type !== 'SecureString' || llmApiKey?.Type !== 'SecureString') {
      throw new Error();
    }
    if (!googleSecret.Value?.trim() || !llmApiKey.Value?.trim()) throw new Error();
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = googleSecret.Value;
    process.env.INTEGRATION_LLM_API_KEY = llmApiKey.Value;
  } catch {
    throw new Error('Unable to read the configured SecureString credentials from SSM Parameter Store');
  } finally {
    client.destroy();
  }
}
