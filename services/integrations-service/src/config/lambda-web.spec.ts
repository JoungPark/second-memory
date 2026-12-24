import { GetParametersCommand, SSMClient, type GetParametersCommandOutput } from '@aws-sdk/client-ssm';
import { loadLambdaWebSecrets } from './lambda-web';

jest.mock('@aws-sdk/client-ssm', () => ({
  ...jest.requireActual<typeof import('@aws-sdk/client-ssm')>('@aws-sdk/client-ssm'),
  SSMClient: jest.fn(),
}));

describe('Integrations Lambda Web SSM credentials', () => {
  const previousEnvironment = process.env;
  const googleName = '/second-memory/integrations-service/google-oauth-client-secret';
  const llmName = '/second-memory/integrations-service/llm-api-key';
  const send = jest.fn<Promise<GetParametersCommandOutput>, [GetParametersCommand, { abortSignal: AbortSignal }]>();
  const destroy = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...previousEnvironment,
      GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME: googleName,
      INTEGRATION_LLM_API_KEY_PARAMETER_NAME: llmName,
      GOOGLE_OAUTH_CLIENT_SECRET: 'previous-google-secret',
      INTEGRATION_LLM_API_KEY: 'previous-llm-key',
    };
    jest.mocked(SSMClient).mockImplementation(() => ({ send, destroy }) as unknown as SSMClient);
    send.mockResolvedValue({
      $metadata: {},
      Parameters: [
        { Name: llmName, Type: 'SecureString', Value: 'llm-test-key' },
        { Name: googleName, Type: 'SecureString', Value: 'google-test-secret' },
      ],
    });
  });

  afterEach(() => {
    process.env = previousEnvironment;
    jest.restoreAllMocks();
  });

  it('loads both Google OAuth and integration LLM secrets by name', async () => {
    await loadLambdaWebSecrets();
    expect(SSMClient).toHaveBeenCalledWith({ maxAttempts: 1 });
    expect(send.mock.calls[0][0].input).toEqual({ Names: [googleName, llmName], WithDecryption: true });
    expect(process.env.GOOGLE_OAUTH_CLIENT_SECRET).toBe('google-test-secret');
    expect(process.env.INTEGRATION_LLM_API_KEY).toBe('llm-test-key');
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects missing, duplicate, or non-secure parameter configuration', async () => {
    process.env.INTEGRATION_LLM_API_KEY_PARAMETER_NAME = '';
    await expect(loadLambdaWebSecrets()).rejects.toThrow(
      'INTEGRATION_LLM_API_KEY_PARAMETER_NAME must be an absolute SSM parameter path',
    );

    process.env.INTEGRATION_LLM_API_KEY_PARAMETER_NAME = googleName;
    await expect(loadLambdaWebSecrets()).rejects.toThrow(
      'Google OAuth and integration LLM credentials require distinct SSM parameters',
    );

    process.env.INTEGRATION_LLM_API_KEY_PARAMETER_NAME = llmName;
    send.mockResolvedValueOnce({
      $metadata: {},
      Parameters: [
        { Name: llmName, Type: 'String', Value: 'plain' },
        { Name: googleName, Type: 'SecureString', Value: 'google-test-secret' },
      ],
    });
    await expect(loadLambdaWebSecrets()).rejects.toThrow(
      'Unable to read the configured SecureString credentials from SSM Parameter Store',
    );
  });
});
