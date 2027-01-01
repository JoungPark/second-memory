import { ClientRegistrationProblem } from '../shared/oauth-errors';
import { isCimdClientId, parseCimdMetadata } from './cimd-metadata';

const CLIENT_ID = 'https://client.example/metadata.json';
const validMetadata = {
  client_id: CLIENT_ID,
  client_name: 'Example AI',
  redirect_uris: ['https://client.example/callback', 'http://localhost:8080/callback'],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
};

describe('CIMD client metadata validation', () => {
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
      { ...validMetadata, token_endpoint_auth_methods_supported: ['private_key_jwt'] },
      { ...validMetadata, token_endpoint_auth_methods_supported: [] },
      { ...validMetadata, token_endpoint_auth_methods_supported: 'none' },
      { ...validMetadata, token_endpoint_auth_method: 1, token_endpoint_auth_methods_supported: ['none'] },
      { ...validMetadata, redirect_uris: [] },
      { ...validMetadata, redirect_uris: ['http://client.example/callback'] },
      { ...validMetadata, redirect_uris: ['https://client.example/callback#fragment'] },
      { ...validMetadata, redirect_uris: ['https://client.example/a', 'https://client.example/a'] },
      { ...validMetadata, grant_types: 'authorization_code' },
      { ...validMetadata, grant_types: ['refresh_token'] },
      { ...validMetadata, response_types: ['token'] },
      { ...validMetadata, client_name: '   ' },
      { ...validMetadata, client_name: 'x'.repeat(201) },
    ];
    for (const metadata of cases) {
      expect(() => parseCimdMetadata(CLIENT_ID, metadata)).toThrow(ClientRegistrationProblem);
    }
  });

  it('selects supported token endpoint auth methods from CIMD metadata', () => {
    const chatGptMetadata = {
      client_id: 'https://chatgpt.com/oauth/client.json',
      client_uri: 'https://chatgpt.com/',
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      client_name: 'ChatGPT',
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
      response_types: ['code'],
      token_endpoint_auth_signing_alg: 'RS256',
      jwks_uri: 'https://chatgpt.com/oauth/jwks.json',
    };
    expect(parseCimdMetadata(chatGptMetadata.client_id, chatGptMetadata)).toEqual({
      clientId: 'https://chatgpt.com/oauth/client.json',
      clientName: 'ChatGPT',
      redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: 'none',
      source: 'cimd',
    });
    expect(
      parseCimdMetadata(CLIENT_ID, {
        ...validMetadata,
        token_endpoint_auth_method: 'private_key_jwt',
        token_endpoint_auth_methods_supported: ['private_key_jwt', 'none'],
      }).tokenEndpointAuthMethod,
    ).toBe('none');
    expect(
      parseCimdMetadata(CLIENT_ID, {
        ...validMetadata,
        token_endpoint_auth_methods_supported: ['none'],
      }).tokenEndpointAuthMethod,
    ).toBe('none');
  });

  it('ignores unsupported extension grants when authorization_code is present', () => {
    expect(
      parseCimdMetadata(CLIENT_ID, {
        ...validMetadata,
        grant_types: ['authorization_code', 'client_credentials'],
      }).grantTypes,
    ).toEqual(['authorization_code']);
  });
});
