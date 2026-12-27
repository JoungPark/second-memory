import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createLambdaRequestSigner } from './aws-request-signer';

export class InternalApiResponseError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`Internal API responded with HTTP ${status}`);
  }
}

@Injectable()
export class InternalApiClient {
  private readonly signer?: ReturnType<typeof createLambdaRequestSigner>;

  constructor(config: ConfigService) {
    if (config.get<boolean>('lambdaWeb')) {
      this.signer = createLambdaRequestSigner(config.getOrThrow<string>('awsRegion'));
    }
  }

  async post<T>(
    address: string,
    request: object,
    timeoutMs: number | undefined,
    requestHeaders: Record<string, string> = {},
  ): Promise<T> {
    return (await this.request<T>('POST', address, request, timeoutMs, requestHeaders)) as T;
  }

  async put<T>(
    address: string,
    request: object,
    timeoutMs: number | undefined,
    requestHeaders: Record<string, string> = {},
  ): Promise<T> {
    return (await this.request<T>('PUT', address, request, timeoutMs, requestHeaders)) as T;
  }

  async delete(
    address: string,
    timeoutMs: number | undefined,
    requestHeaders: Record<string, string> = {},
  ): Promise<void> {
    await this.request<void>('DELETE', address, undefined, timeoutMs, requestHeaders);
  }

  private async request<T>(
    method: 'POST' | 'PUT' | 'DELETE',
    address: string,
    request: object | undefined,
    timeoutMs: number | undefined,
    requestHeaders: Record<string, string>,
  ): Promise<T | undefined> {
    const url = new URL(address);
    const body = request === undefined ? undefined : JSON.stringify(request);
    const headers: Record<string, string> = {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...requestHeaders,
    };
    const signed = this.signer
      ? await this.signer.sign({
          method,
          protocol: url.protocol,
          hostname: url.hostname,
          path: url.pathname,
          ...(body === undefined ? {} : { body }),
          headers: { ...headers, host: url.host },
        })
      : undefined;
    const response = await fetch(url, {
      method,
      headers: signed?.headers ?? headers,
      ...(body === undefined ? {} : { body }),
      ...(timeoutMs === undefined ? {} : { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' as const }),
    });
    if (!response.ok) {
      let code: string | undefined;
      if (response.headers.get('content-type')?.includes('application/json')) {
        const error = (await response.json().catch(() => null)) as { code?: unknown } | null;
        if (typeof error?.code === 'string') code = error.code;
      } else {
        await response.body?.cancel();
      }
      throw new InternalApiResponseError(response.status, code);
    }
    if (response.status === 204) return undefined;
    return (await response.json()) as T;
  }
}
