import { readLambdaWebAddress } from './lambda-web';

describe('OAuth Service Lambda Web address', () => {
  it('reads an IPv4 or hostname endpoint', () => {
    expect(readLambdaWebAddress('127.0.0.1:8080')).toEqual({ host: '127.0.0.1', port: 8080 });
    expect(readLambdaWebAddress('localhost:3005')).toEqual({ host: 'localhost', port: 3005 });
  });

  it('reads an IPv6 endpoint', () => {
    expect(readLambdaWebAddress('[::1]:8080')).toEqual({ host: '::1', port: 8080 });
  });

  it('rejects malformed endpoints and invalid ports', () => {
    expect(() => readLambdaWebAddress('localhost')).toThrow(
      'AWS_LAMBDA_HTTP_ENDPOINT must contain a valid host and port',
    );
    expect(() => readLambdaWebAddress('localhost:0')).toThrow(
      'AWS_LAMBDA_HTTP_ENDPOINT must contain a valid host and port',
    );
    expect(() => readLambdaWebAddress('localhost:70000')).toThrow(
      'AWS_LAMBDA_HTTP_ENDPOINT must contain a valid host and port',
    );
  });
});
