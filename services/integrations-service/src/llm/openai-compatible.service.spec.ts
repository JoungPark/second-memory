import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import configuration from '../config/configuration';
import { OpenAiCompatibleService } from './openai-compatible.service';

function createService(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    'llm.baseUrl': 'https://example.test/v1/',
    'llm.apiKey': 'test-key',
    'llm.model': 'integration-model',
    'llm.timeoutMs': 1234,
    ...overrides,
  };
  return new OpenAiCompatibleService({
    get: jest.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService);
}

afterEach(() => jest.restoreAllMocks());

describe('OpenAiCompatibleService', () => {
  it('calls its configured OpenAI-compatible endpoint with the configured timeout', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: '  Extracted memory  ' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
    );
    const messages = [
      { role: 'system' as const, content: 'System prompt' },
      { role: 'user' as const, content: 'Email body' },
    ];

    await expect(createService().chat(messages)).resolves.toEqual({
      content: 'Extracted memory',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });
    expect(timeout).toHaveBeenCalledWith(1234);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-key' },
        body: JSON.stringify({ model: 'integration-model', messages }),
        redirect: 'error',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('omits Authorization when the integration API key is empty', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Memory' } }] }));
    await expect(createService({ 'llm.apiKey': '' }).chat([{ role: 'user', content: 'Email' }])).resolves.toEqual({
      content: 'Memory',
      usage: undefined,
    });
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('maps HTTP, network, and invalid JSON failures to ServiceUnavailableException', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('model unavailable', { status: 503 }))
      .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'))
      .mockResolvedValueOnce(Response.json(['not-an-object']));
    const service = createService();

    for (let attempt = 0; attempt < 3; attempt++) {
      const error = await service.chat([{ role: 'user', content: 'Email' }]).catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(error).toMatchObject({ message: 'LLM request failed' });
    }
  });

  it('rejects missing, empty, or whitespace-only LLM output', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '   \n' } }] }))
      .mockResolvedValueOnce(Response.json({ choices: [] }))
      .mockResolvedValueOnce(Response.json({}));
    const service = createService();

    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(service.chat([{ role: 'user', content: 'Email' }])).rejects.toThrow(
        'LLM returned an empty response',
      );
    }
  });

  it('validates its configuration and reads integration-specific environment values', () => {
    expect(() => createService({ 'llm.baseUrl': ' ' })).toThrow('Integration LLM base URL and model are required');
    expect(() => createService({ 'llm.model': '' })).toThrow('Integration LLM base URL and model are required');
    expect(() => createService({ 'llm.timeoutMs': 0 })).toThrow(
      'INTEGRATION_LLM_TIMEOUT_MS must be a positive integer',
    );

    const environment = jest.replaceProperty(process, 'env', {
      ...process.env,
      INTEGRATION_LLM_BASE_URL: 'https://provider.example/v1',
      INTEGRATION_LLM_MODEL: 'provider-model',
      INTEGRATION_LLM_TIMEOUT_MS: '9000',
      INTEGRATION_LLM_API_KEY: 'local-key',
    });
    try {
      expect(configuration().llm).toEqual({
        baseUrl: 'https://provider.example/v1',
        model: 'provider-model',
        timeoutMs: 9000,
        apiKey: 'local-key',
      });
    } finally {
      environment.restore();
    }
  });
});
