import { HttpsCimdClientLoader, isPublicIp } from './cimd-loader';

describe('CIMD client metadata loader', () => {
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
