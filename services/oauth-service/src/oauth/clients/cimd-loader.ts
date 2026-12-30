import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import ipaddr from 'ipaddr.js';
import { CIMD_MAX_BYTES, CIMD_TIMEOUT_MS } from '../shared/oauth.constants';
import { isCimdClientId } from './client-metadata';

export const CIMD_LOADER = Symbol('CIMD_LOADER');

export interface CimdLoader {
  load(clientId: string): Promise<unknown>;
}

@Injectable()
export class HttpsCimdClientLoader implements CimdLoader {
  async load(clientId: string): Promise<unknown> {
    if (!isCimdClientId(clientId)) throw new Error('Client ID is not an HTTPS metadata URL');
    const url = new URL(clientId);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(hostname) !== 0 && !isPublicIp(hostname)) {
      throw new Error('Client metadata host is not public');
    }
    const body = await this.fetchJson(url);
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new Error('Client metadata is not valid JSON');
    }
  }

  private fetchJson(url: URL): Promise<string> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error, body?: string) => {
        if (settled) return;
        settled = true;
        if (error) reject(error);
        else resolve(body ?? '');
      };

      const options: RequestOptions = {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': 'SecondMemoryOAuth/1.0',
        },
        timeout: CIMD_TIMEOUT_MS,
        signal: AbortSignal.timeout(CIMD_TIMEOUT_MS),
        lookup: ((hostname, lookupOptions, callback) => {
          dnsLookup(
            hostname,
            {
              family: typeof lookupOptions === 'number' ? lookupOptions : lookupOptions.family,
              all: true,
              verbatim: true,
            },
            (error, addresses) => {
              if (error) {
                callback(error, '', 0);
                return;
              }
              const list = normalizeAddresses(addresses, lookupOptions);
              if (list.length === 0 || list.some((entry) => !isPublicIp(entry.address))) {
                callback(new Error('Client metadata host is not public'), '', 0);
                return;
              }
              if (typeof lookupOptions === 'object' && lookupOptions.all) {
                (callback as unknown as (error: null, addresses: LookupAddress[]) => void)(null, list);
              } else {
                callback(null, list[0].address, list[0].family);
              }
            },
          );
        }) as RequestOptions['lookup'],
      };

      const request = httpsRequest(url, options, (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          finish(new Error('Client metadata request failed'));
          return;
        }
        const contentType = String(response.headers['content-type'] ?? '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        if (contentType !== 'application/json') {
          response.resume();
          finish(new Error('Client metadata must be application/json'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > CIMD_MAX_BYTES) {
            response.destroy();
            finish(new Error('Client metadata is too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          if (!settled) finish(undefined, Buffer.concat(chunks).toString('utf8'));
        });
        response.on('error', (error) => finish(error));
      });
      request.on('timeout', () => request.destroy(new Error('Client metadata request timed out')));
      request.on('error', (error) => finish(error));
      request.end();
    });
  }
}

function normalizeAddresses(
  addresses: LookupAddress | LookupAddress[],
  options: Parameters<NonNullable<RequestOptions['lookup']>>[1],
): LookupAddress[] {
  const list = Array.isArray(addresses) ? addresses : [addresses];
  if (typeof options === 'object' && options.all) return list;
  if (typeof options === 'object' && options.family) return list.filter((entry) => entry.family === options.family);
  return list;
}

export function isPublicIp(address: string): boolean {
  if (isIP(address) === 0) return false;
  const parsed = ipaddr.parse(address);
  if (parsed.kind() === 'ipv6') {
    const ipv6 = parsed as ipaddr.IPv6;
    if (ipv6.isIPv4MappedAddress()) return ipv6.toIPv4Address().range() === 'unicast';
    return ipv6.range() === 'unicast';
  }
  return parsed.range() === 'unicast';
}
