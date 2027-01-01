import type { ConfigService } from '@nestjs/config';

export function userServiceBaseUrl(config: ConfigService): string {
  const address = config.get<string>('userServiceUrl');
  const url = address && URL.parse(address);
  if (
    !url ||
    (url.protocol !== 'https:' && (url.protocol !== 'http:' || config.get<boolean>('lambdaWeb'))) ||
    url.username ||
    url.password ||
    /[?#]/.test(url.href)
  ) {
    throw new Error('INTERNAL_USER_SERVICE_URL must be a valid HTTP endpoint URL and use HTTPS on Lambda');
  }
  return url.href.replace(/\/+$/, '');
}
