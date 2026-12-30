import type { OAuthGrantSummary } from '@second-memory/client-sdk';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useOAuthGrants } from './useOAuthGrants';

const mocks = vi.hoisted(() => ({
  oauthApi: {
    listGrants: vi.fn(),
    revokeGrant: vi.fn(),
  },
}));

vi.mock('./OAuthApiProvider', () => ({ useOAuthApi: () => mocks.oauthApi }));

const grant: OAuthGrantSummary = {
  grantId: '00000000-0000-4000-8000-000000000043',
  clientId: 'https://claude.example.test/client.json',
  clientName: 'Claude',
  scopes: ['memories:read'],
  resource: 'https://mcp.example.test',
  createdAt: '2026-12-30T00:00:00.000Z',
};

describe('useOAuthGrants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.oauthApi.listGrants.mockResolvedValue({ grants: [grant] });
    mocks.oauthApi.revokeGrant.mockResolvedValue(undefined);
  });

  it('loads connected apps on mount and supports refresh', async () => {
    const { result } = renderHook(() => useOAuthGrants());

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.grants).toEqual([grant]);
    expect(result.current.error).toBeNull();
    expect(mocks.oauthApi.listGrants).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refresh();
    });
    expect(mocks.oauthApi.listGrants).toHaveBeenCalledTimes(2);
  });

  it('revokes a grant and removes it from the list', async () => {
    let resolveRevoke!: () => void;
    mocks.oauthApi.revokeGrant.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveRevoke = resolve;
      }),
    );
    const { result } = renderHook(() => useOAuthGrants());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.revokeGrant(grant.grantId);
    });
    expect(result.current.revokingId).toBe(grant.grantId);

    await act(async () => {
      resolveRevoke();
      await pending;
    });
    expect(mocks.oauthApi.revokeGrant).toHaveBeenCalledWith(grant.grantId);
    expect(result.current.grants).toEqual([]);
    expect(result.current.revokingId).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('keeps the grant and reports an error when revocation fails', async () => {
    mocks.oauthApi.revokeGrant.mockRejectedValueOnce(new Error('Connected app not found'));
    const { result } = renderHook(() => useOAuthGrants());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.revokeGrant(grant.grantId)).toBe(false);
    });
    expect(result.current.grants).toEqual([grant]);
    expect(result.current.error).toBe('Connected app not found');
    expect(result.current.revokingId).toBeNull();
  });

  it('reports a load error and recovers on refresh', async () => {
    mocks.oauthApi.listGrants.mockRejectedValueOnce(new Error('network down'));
    const { result } = renderHook(() => useOAuthGrants());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('network down');
    expect(result.current.grants).toEqual([]);

    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.grants).toEqual([grant]);
  });
});
