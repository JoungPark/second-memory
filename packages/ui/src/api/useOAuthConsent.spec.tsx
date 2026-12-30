import { OAuthConsentRequestUnavailableError, type OAuthConsentDetails } from '@second-memory/client-sdk';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useOAuthConsent } from './useOAuthConsent';

const mocks = vi.hoisted(() => ({
  oauthApi: {
    getConsentDetails: vi.fn(),
    decideConsent: vi.fn(),
  },
}));

vi.mock('./OAuthApiProvider', () => ({ useOAuthApi: () => mocks.oauthApi }));

const requestId = 'request-1';
const details: OAuthConsentDetails = {
  clientName: 'Claude',
  scopes: ['memories:read'],
  resource: 'https://mcp.example.test',
  redirectUri: 'https://claude.example.test/callback',
  redirectHost: 'claude.example.test',
  expiresAt: '2026-12-31T00:10:00.000Z',
};

describe('useOAuthConsent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.oauthApi.getConsentDetails.mockResolvedValue(details);
    mocks.oauthApi.decideConsent.mockResolvedValue({
      redirectUrl: 'https://claude.example.test/callback?code=abc&state=xyz',
    });
  });

  it('loads consent details for the request', async () => {
    const { result } = renderHook(() => useOAuthConsent(requestId, vi.fn()));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.details).toEqual(details);
    expect(result.current.error).toBeNull();
    expect(mocks.oauthApi.getConsentDetails).toHaveBeenCalledTimes(1);
    expect(mocks.oauthApi.getConsentDetails.mock.calls[0]?.[0]).toBe(requestId);
    expect(mocks.oauthApi.getConsentDetails.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
  });

  it('navigates to the client redirect URL after approving or denying', async () => {
    const navigate = vi.fn();
    const { result } = renderHook(() => useOAuthConsent(requestId, navigate));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.decide(true)).toBe(true);
    });
    expect(mocks.oauthApi.decideConsent).toHaveBeenLastCalledWith(requestId, { approve: true });
    expect(navigate).toHaveBeenLastCalledWith('https://claude.example.test/callback?code=abc&state=xyz');

    mocks.oauthApi.decideConsent.mockResolvedValueOnce({
      redirectUrl: 'https://claude.example.test/callback?error=access_denied&state=xyz',
    });
    await act(async () => {
      expect(await result.current.decide(false)).toBe(true);
    });
    expect(mocks.oauthApi.decideConsent).toHaveBeenLastCalledWith(requestId, { approve: false });
    expect(navigate).toHaveBeenLastCalledWith('https://claude.example.test/callback?error=access_denied&state=xyz');
    expect(result.current.submitting).toBe(false);
  });

  it('reports an unavailable consent request with its friendly message', async () => {
    mocks.oauthApi.getConsentDetails.mockRejectedValueOnce(new OAuthConsentRequestUnavailableError());
    const { result } = renderHook(() => useOAuthConsent(requestId, vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.details).toBeNull();
    expect(result.current.error).toBe('This authorization request is invalid or expired.');
  });

  it('keeps the details visible and reports an error when the decision fails', async () => {
    mocks.oauthApi.decideConsent.mockRejectedValueOnce(new OAuthConsentRequestUnavailableError());
    const navigate = vi.fn();
    const { result } = renderHook(() => useOAuthConsent(requestId, navigate));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.decide(true)).toBe(false);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(result.current.details).toEqual(details);
    expect(result.current.error).toBe('This authorization request is invalid or expired.');
    expect(result.current.submitting).toBe(false);
  });

  it('retries loading after a failure', async () => {
    mocks.oauthApi.getConsentDetails.mockRejectedValueOnce(new Error('network down'));
    const { result } = renderHook(() => useOAuthConsent(requestId, vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('network down');

    await act(async () => {
      await result.current.retry();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.details).toEqual(details);
  });
});
