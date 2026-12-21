import { afterEach, describe, expect, test, vi } from 'vitest';
import { normalizeServerUrl } from '#src/shared/serverUrl';
import { validateServerUrl } from '#utils/settings';
import { proxyPing, proxyCommand, proxyJobsGet, proxyCookiesGet } from '#src/background/apiProxy';

afterEach(() => vi.unstubAllGlobals());

describe('server transport policy', () => {
  test.each([
    ['https://nas.example.test:8443/', 'https://nas.example.test:8443'],
    ['https://192.168.1.239:7755/gdluxx/', 'https://192.168.1.239:7755/gdluxx'],
    ['http://localhost:7755/', 'http://localhost:7755'],
    ['http://127.0.0.1:7755', 'http://127.0.0.1:7755'],
    ['http://[::1]:7755', 'http://[::1]:7755'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeServerUrl(input)).toBe(expected);
    expect(validateServerUrl(input).valid).toBe(true);
  });

  test.each([
    'http://192.168.1.239:7755',
    'http://nas.local',
    'http://100.93.238.54:7755',
    'http://localhost.example.test',
    'http://[::2]',
    'http://0.0.0.0:7755',
    'https://user:password@nas.example.test',
    'http://localhost@nas.example.test',
    'https://@nas.example.test',
    'https://nas.example.test?token=secret',
    'https://nas.example.test/#fragment',
    'ftp://nas.example.test',
    'nas.example.test',
    'https:///nas.example.test',
    'http://localhost\\@nas.example.test',
  ])('rejects %s before any network request', async (input) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(() => normalizeServerUrl(input)).toThrow();
    expect(validateServerUrl(input).valid).toBe(false);
    for (const result of await Promise.all([
      proxyPing(input, 'secret'),
      proxyCommand(input, 'secret', ['https://example.com/artwork']),
      proxyJobsGet(input, 'secret', ['1']),
      proxyCookiesGet(input, 'secret'),
    ]))
      expect(result.success).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('ping and command never follow even an HTTPS redirect', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(null, { status: 307, headers: { Location: 'http://unsafe.example.test' } }),
      );
    vi.stubGlobal('fetch', fetch);
    const base = 'https://nas.example.test:8443/gdluxx/';
    expect((await proxyPing(base, 'secret')).success).toBe(false);
    expect((await proxyCommand(base, 'secret', ['https://example.com/artwork'])).success).toBe(
      false,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      'https://nas.example.test:8443/gdluxx/api/extension/ping',
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      'https://nas.example.test:8443/gdluxx/api/extension/external',
      expect.objectContaining({ redirect: 'manual' }),
    );
  });
});
