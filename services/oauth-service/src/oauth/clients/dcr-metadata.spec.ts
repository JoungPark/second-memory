import { ClientRegistrationProblem } from '../shared/oauth-errors';
import { parseDcrMetadata } from './dcr-metadata';

const validMetadata = {
  client_name: 'Example AI',
  redirect_uris: ['https://client.example/callback'],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
};

describe('DCR client metadata validation', () => {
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

  it('keeps DCR registration public and strict about supported grants', () => {
    expect(parseDcrMetadata(validMetadata)).toEqual({
      clientName: 'Example AI',
      redirectUris: ['https://client.example/callback'],
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: 'none',
    });
    expect(() =>
      parseDcrMetadata({
        ...validMetadata,
        grant_types: ['authorization_code', 'client_credentials'],
      }),
    ).toThrow(ClientRegistrationProblem);
    expect(() =>
      parseDcrMetadata({
        ...validMetadata,
        token_endpoint_auth_method: 'private_key_jwt',
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      }),
    ).toThrow(ClientRegistrationProblem);
  });
});
