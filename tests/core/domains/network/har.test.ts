import { describe, expect, it } from 'vitest';

import { buildHar, normalizeProtocol } from '@core/domains/network/har';

describe('normalizeProtocol', () => {
  it.each([
    ['h2', 'HTTP/2'],
    ['h2c', 'HTTP/2'],
    ['http/2', 'HTTP/2'],
    ['h3', 'HTTP/3'],
    ['http/3', 'HTTP/3'],
    ['http/2+quic/46', 'HTTP/3'],
    ['http/1.0', 'HTTP/1.0'],
    ['HTTP/1.1', 'HTTP/1.1'],
    ['', 'HTTP/1.1'],
    [undefined, 'HTTP/1.1'],
    ['spdy', 'HTTP/1.1'],
  ])('maps %s to %s', (input, expected) => {
    expect(normalizeProtocol(input)).toBe(expected);
  });
});

describe('buildHar protocol normalization', () => {
  it('uses normalized request and response protocols independently', async () => {
    const har = await buildHar({
      requests: [
        {
          requestId: 'req-1',
          url: 'https://example.test/api',
          method: 'GET',
          protocol: 'h2',
        },
      ],
      getResponse: () => ({
        status: 200,
        statusText: 'OK',
        protocol: 'h3',
      }),
      getResponseBody: async () => null,
      includeBodies: false,
      creatorVersion: 'test',
    });

    expect(har.log.entries[0]?.request.httpVersion).toBe('HTTP/2');
    expect(har.log.entries[0]?.response.httpVersion).toBe('HTTP/3');
    expect(har.log.creator.name).toBe('jshook-cli');
  });

  it('accepts NetworkRequest httpVersion as the request protocol source', async () => {
    const har = await buildHar({
      requests: [
        {
          requestId: 'req-1',
          url: 'https://example.test/api',
          method: 'GET',
          httpVersion: 'h2',
        },
      ],
      getResponse: () => undefined,
      getResponseBody: async () => null,
      includeBodies: false,
    });

    expect(har.log.entries[0]?.request.httpVersion).toBe('HTTP/2');
  });
});
