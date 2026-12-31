import type { InternalApiClient } from '@second-memory/nest-internal-api';
import { McpMemoryClient } from './mcp-memory.client';
import type { McpSettings } from '../settings/mcp-settings';

describe('McpMemoryClient', () => {
  const context = { tenantId: 'tenant-a', userId: 'user-a' };
  const headers = { 'x-tenant-id': 'tenant-a', 'x-user-id': 'user-a' };

  function createClient() {
    const post = jest.fn().mockResolvedValue({});
    const client = new McpMemoryClient(
      { post } as unknown as InternalApiClient,
      { memoryServiceUrl: 'https://memory-internal.example.test' } as McpSettings,
    );
    return { client, post };
  }

  it('searches with the token context headers', async () => {
    const { client, post } = createClient();
    await client.searchMemories(context, { query: 'travel plans', topK: 10 });

    expect(post).toHaveBeenCalledWith(
      'https://memory-internal.example.test/internal/v1/mcp/memories/search',
      { query: 'travel plans', topK: 10 },
      20_000,
      headers,
    );
  });

  it('creates a note with the token context headers', async () => {
    const { client, post } = createClient();
    await client.createMemory(context, { content: 'Save this note', idempotencyKey: 'mcp-save-1' });

    expect(post).toHaveBeenCalledWith(
      'https://memory-internal.example.test/internal/v1/mcp/memories',
      { content: 'Save this note', idempotencyKey: 'mcp-save-1' },
      20_000,
      headers,
    );
  });
});
