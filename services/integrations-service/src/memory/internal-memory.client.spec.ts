import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalApiClient, InternalApiResponseError } from '@second-memory/nest-internal-api';
import { MEMORY_WRITE_REJECTED, type RequestContext } from '@second-memory/shared-types';
import { InternalMemoryClient, MemoryNotFoundError, MemoryWriteRejectedError } from './internal-memory.client';

const context: RequestContext = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
};
const request = {
  entryType: 'email' as const,
  content: 'Generated memory',
  occurredAt: '2026-12-20T10:00:00.000000Z',
  sourceReferences: ['https://mail.google.com/mail/u/0/#all/message-1'],
  idempotencyKey: 'gmail:1234567890:message-1',
};

function fixture() {
  const internalApi = { post: jest.fn(), put: jest.fn(), delete: jest.fn() };
  const client = new InternalMemoryClient(
    new ConfigService({ memoryServiceUrl: 'https://memory.example.test/', lambdaWeb: false }),
    internalApi as unknown as InternalApiClient,
  );
  return { client, internalApi };
}

describe('InternalMemoryClient', () => {
  it('posts internal email memory captures with resolved account headers', async () => {
    const { client, internalApi } = fixture();
    const response = { id: 'memory-1', createdAt: '2026-12-24T00:00:00.000Z' };
    internalApi.post.mockResolvedValueOnce(response);
    await expect(client.createMemory(context, request)).resolves.toEqual(response);
    expect(internalApi.post).toHaveBeenCalledWith(
      'https://memory.example.test/internal/v1/memories',
      request,
      undefined,
      {
        'x-tenant-id': context.tenantId,
        'x-user-id': context.userId,
      },
    );
  });

  it('classifies confirmed memory rejections', async () => {
    const { client, internalApi } = fixture();
    internalApi.post
      .mockRejectedValueOnce(new InternalApiResponseError(422))
      .mockRejectedValueOnce(new InternalApiResponseError(503, MEMORY_WRITE_REJECTED));
    await expect(client.createMemory(context, request)).rejects.toBeInstanceOf(MemoryWriteRejectedError);
    await expect(client.createMemory(context, request)).rejects.toBeInstanceOf(MemoryWriteRejectedError);
  });

  it('keeps ambiguous transport and 5xx failures retryable', async () => {
    const { client, internalApi } = fixture();
    internalApi.post
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockRejectedValueOnce(new InternalApiResponseError(503));
    await expect(client.createMemory(context, request)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(client.createMemory(context, request)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('updates and deletes internal memories with resolved account headers', async () => {
    const { client, internalApi } = fixture();
    const memoryId = 'memory with spaces';
    const update = {
      content: 'Updated memory',
      occurredAt: '2026-12-29T09:00:00.000Z',
      sourceReferences: ['https://calendar.google.com/event'],
    };
    internalApi.put.mockResolvedValueOnce({ id: 'memory-1' });
    internalApi.delete.mockResolvedValueOnce(undefined);

    await expect(client.updateMemory(context, memoryId, update)).resolves.toEqual({ id: 'memory-1' });
    expect(internalApi.put).toHaveBeenCalledWith(
      'https://memory.example.test/internal/v1/memories/memory%20with%20spaces',
      update,
      undefined,
      {
        'x-tenant-id': context.tenantId,
        'x-user-id': context.userId,
      },
    );

    await expect(client.deleteMemory(context, memoryId)).resolves.toBeUndefined();
    expect(internalApi.delete).toHaveBeenCalledWith(
      'https://memory.example.test/internal/v1/memories/memory%20with%20spaces',
      undefined,
      {
        'x-tenant-id': context.tenantId,
        'x-user-id': context.userId,
      },
    );
  });

  it('maps 404 on update and delete to MemoryNotFoundError and other failures to 503', async () => {
    const { client, internalApi } = fixture();
    internalApi.put
      .mockRejectedValueOnce(new InternalApiResponseError(404))
      .mockRejectedValueOnce(new InternalApiResponseError(503));
    internalApi.delete
      .mockRejectedValueOnce(new InternalApiResponseError(404))
      .mockRejectedValueOnce(new Error('socket hang up'));

    await expect(client.updateMemory(context, 'memory-1', { content: 'Updated' })).rejects.toBeInstanceOf(
      MemoryNotFoundError,
    );
    await expect(client.updateMemory(context, 'memory-1', { content: 'Updated' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(client.deleteMemory(context, 'memory-1')).rejects.toBeInstanceOf(MemoryNotFoundError);
    await expect(client.deleteMemory(context, 'memory-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
