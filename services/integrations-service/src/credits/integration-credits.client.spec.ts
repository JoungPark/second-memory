import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalApiClient, InternalApiResponseError } from '@second-memory/nest-internal-api';
import type { RequestContext } from '@second-memory/shared-types';
import { InsufficientIntegrationCreditsError, IntegrationCreditsClient } from './integration-credits.client';

const context: RequestContext = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
};
const chargeId = '00000000-0000-4000-8000-000000000003';
const balance = { noteRemaining: 5, askRemaining: 3, resetsAt: '2026-12-25T00:00:00.000Z' };

function fixture() {
  const internalApi = { post: jest.fn() };
  const client = new IntegrationCreditsClient(
    new ConfigService({ userServiceUrl: 'https://user.example.test', lambdaWeb: false }),
    internalApi as unknown as InternalApiClient,
  );
  return { client, internalApi };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('IntegrationCreditsClient', () => {
  it('charges integration_memory with a stable charge ID and account headers', async () => {
    const { client, internalApi } = fixture();
    internalApi.post.mockResolvedValueOnce({ outcome: 'charged', ...balance });

    await expect(client.charge(context, chargeId)).resolves.toBe('charged');
    expect(internalApi.post).toHaveBeenCalledWith(
      'https://user.example.test/internal/v1/credits/charge',
      { chargeId, kind: 'integration_memory' },
      4000,
      { 'x-tenant-id': context.tenantId, 'x-user-id': context.userId },
    );
  });

  it('reports already_refunded and insufficient Ask credits', async () => {
    const { client, internalApi } = fixture();
    internalApi.post.mockResolvedValueOnce({ outcome: 'already_refunded' });
    await expect(client.charge(context, chargeId)).resolves.toBe('already_refunded');

    internalApi.post.mockResolvedValueOnce({
      outcome: 'insufficient_credits',
      ...balance,
      askRemaining: 0,
    });
    const error = await client.charge(context, chargeId).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(InsufficientIntegrationCreditsError);
    expect(error).toMatchObject({ askRemaining: 0, resetsAt: balance.resetsAt });
    expect(internalApi.post).toHaveBeenCalledTimes(2);
  });

  it('retries ambiguous charge failures once with the same charge ID', async () => {
    const { client, internalApi } = fixture();
    internalApi.post
      .mockRejectedValueOnce(new InternalApiResponseError(503))
      .mockResolvedValueOnce({ outcome: 'charged', ...balance });
    await expect(client.charge(context, chargeId)).resolves.toBe('charged');
    expect(internalApi.post).toHaveBeenCalledTimes(2);
    expect(internalApi.post.mock.calls[0][1]).toEqual(internalApi.post.mock.calls[1][1]);

    internalApi.post.mockReset();
    internalApi.post
      .mockRejectedValueOnce(new InternalApiResponseError(503))
      .mockRejectedValueOnce(new InternalApiResponseError(503));
    await expect(client.charge(context, chargeId)).rejects.toBeInstanceOf(ServiceUnavailableException);

    internalApi.post.mockReset();
    internalApi.post.mockRejectedValueOnce(new InternalApiResponseError(400));
    await expect(client.charge(context, chargeId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(internalApi.post).toHaveBeenCalledTimes(1);
  });

  it('refunds and tolerates refund failures without hiding the original failure', async () => {
    const { client, internalApi } = fixture();
    internalApi.post.mockResolvedValueOnce({ outcome: 'refunded' });
    await expect(client.refund(context, chargeId)).resolves.toBeUndefined();
    expect(internalApi.post).toHaveBeenCalledWith(
      'https://user.example.test/internal/v1/credits/refund',
      { chargeId },
      4000,
      { 'x-tenant-id': context.tenantId, 'x-user-id': context.userId },
    );

    internalApi.post.mockRejectedValueOnce(new Error('network down'));
    await expect(client.refund(context, chargeId)).resolves.toBeUndefined();
  });
});
