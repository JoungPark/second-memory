import { ClientRegistrationProblem } from '../shared/oauth-errors';
import { HttpsCimdClientLoader, isPublicIp } from './cimd-loader';
import { isCimdClientId, parseCimdMetadata, parseDcrMetadata } from './client-metadata';

const CLIENT_ID = 'https://client.example/metadata.json';
const validMetadata = {
  client_id: CLIENT_ID,
  client_name: 'Example AI',
  redirect_uris: ['https://client.example/callback', 'http://localhost:8080/callback'],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
};

describe('OAuth client metadata validation', () => {
  it('identifies HTTPS client metadata document URLs', () => {
    expect(isCimdClientId(CLIENT_ID)).toBe(true);
    expect(isCimdClientId('https://client.example/metadata.json?version=1')).toBe(true);
    expect(isCimdClientId('http://client.example/metadata.json')).toBe(false);
    expect(isCimdClientId('https://client.example/metadata.json#fragment')).toBe(false);
    expect(isCimdClientId('https://user:pass@client.example/metadata.json')).toBe(false);
    expect(isCimdClientId('https://Client.Example/metadata.json')).toBe(false);
    expect(isCimdClientId('oauth_client_id')).toBe(false);
  });

  it('parses valid CIMD metadata and requires a matching client_id', () => {
    expect(parseCimdMetadata(CLIENT_ID, validMetadata)).toEqual({
      clientId: CLIENT_ID,
      clientName: 'Example AI',
      redirectUris: ['https://client.example/callback', 'http://localhost:8080/callback'],
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: 'none',
      source: 'cimd',
    });
    expect(() => parseCimdMetadata('https://other.example/metadata.json', validMetadata)).toThrow('client_id mismatch');
  });

  it('rejects CIMD metadata with invalid public-client fields', () => {
    const cases: Record<string, unknown>[] = [
      { ...validMetadata, token_endpoint_auth_method: 'client_secret_basic' },
      { ...validMetadata, redirect_uris: [] },
      { ...validMetadata, redirect_uris: ['http://client.example/callback'] },
      { ...validMetadata, redirect_uris: ['https://client.example/callback#fragment'] },
      { ...validMetadata, redirect_uris: ['https://client.example/a', 'https://client.example/a'] },
      { ...validMetadata, grant_types: ['authorization_code', 'client_credentials'] },
      { ...validMetadata, grant_types: ['refresh_token'] },
      { ...validMetadata, response_types: ['token'] },
      { ...validMetadata, client_name: '   ' },
      { ...validMetadata, client_name: 'x'.repeat(201) },
    ];
    for (const metadata of cases) {
      expect(() => parseCimdMetadata(CLIENT_ID, metadata)).toThrow(ClientRegistrationProblem);
    }
  });

  it('parses DCR metadata with public-client defaults and name fallback', () => {
    expect(
      parseDcrMetadata({
        redirect_uris: ['https://client.test/callback'],
      }),
    ).toEqual({
      clientName: 'client.test',
      redirectUris: ['https://client.test/callback'],
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: 'none',
    });
    expect(() =>
      parseDcrMetadata({
        redirect_uris: ['http://client.test/callback'],
      }),
    ).toThrow(ClientRegistrationProblem);
  });

  it('allows only public internet addresses for CIMD fetches', () => {
    expect(isPublicIp('8.8.8.8')).toBe(true);
    expect(isPublicIp('2606:4700:4700::1111')).toBe(true);
    for (const address of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      'fc00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'not-an-address',
    ]) {
      expect(isPublicIp(address)).toBe(false);
    }
  });

  it('rejects non-HTTPS and private-address CIMD URLs before fetching', async () => {
    const loader = new HttpsCimdClientLoader();
    await expect(loader.load('http://client.example/metadata.json')).rejects.toThrow('HTTPS');
    await expect(loader.load('https://127.0.0.1/metadata.json')).rejects.toThrow('not public');
    await expect(loader.load('https://[::1]/metadata.json')).rejects.toThrow('not public');
  });
});
