import { describe, expect, it } from 'vitest';

import type {
  NetworkInitiator,
  NetworkRemoteAddress,
  NetworkRequest,
  NetworkResponse,
  NetworkSecurityDetails,
  NetworkTiming,
} from '@modules/monitor/NetworkMonitor.types';
import { TEST_URLS, withPath } from '@tests/shared/test-urls';

describe('NetworkMonitor.types.ts', () => {
  it('defines NetworkRequest with required fields', () => {
    const request: NetworkRequest = {
      requestId: 'req-1',
      url: withPath(TEST_URLS.root, 'api'),
      method: 'GET',
      headers: { 'content-type': 'application/json' },
      timestamp: Date.now(),
    };

    expect(request.requestId).toBe('req-1');
    expect(request.url).toBe(withPath(TEST_URLS.root, 'api'));
    expect(request.method).toBe('GET');
    expect(request.headers).toEqual({ 'content-type': 'application/json' });
    expect(typeof request.timestamp).toBe('number');
  });

  it('defines NetworkRequest with optional fields', () => {
    const request: NetworkRequest = {
      requestId: 'req-2',
      url: withPath(TEST_URLS.root, 'submit'),
      method: 'POST',
      headers: {},
      postData: '{"key":"value"}',
      timestamp: 1000,
      type: 'XHR',
      initiator: { type: 'script' } as NetworkInitiator,
    };

    expect(request.postData).toBe('{"key":"value"}');
    expect(request.type).toBe('XHR');
    expect(request.initiator).toEqual({ type: 'script' });
  });

  it('defines NetworkResponse with required fields', () => {
    const response: NetworkResponse = {
      requestId: 'req-1',
      url: withPath(TEST_URLS.root, 'api'),
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      mimeType: 'application/json',
      timestamp: Date.now(),
    };

    expect(response.requestId).toBe('req-1');
    expect(response.status).toBe(200);
    expect(response.statusText).toBe('OK');
    expect(response.mimeType).toBe('application/json');
    expect(typeof response.timestamp).toBe('number');
  });

  it('defines NetworkResponse with optional fields', () => {
    const response: NetworkResponse = {
      requestId: 'req-3',
      url: withPath(TEST_URLS.root, 'cached'),
      status: 304,
      statusText: 'Not Modified',
      headers: {},
      mimeType: 'text/html',
      timestamp: 2000,
      fromCache: true,
      timing: { requestTime: 100 } as NetworkTiming,
      protocol: 'h2',
      securityDetails: { protocol: 'TLS 1.3', cipher: 'AES_128_GCM' } as NetworkSecurityDetails,
      remoteAddress: { ip: '203.0.113.10', port: 443 } as NetworkRemoteAddress,
    };

    expect(response.fromCache).toBe(true);
    expect(response.timing).toEqual({ requestTime: 100 });
    expect(response.protocol).toBe('h2');
    expect(response.securityDetails?.protocol).toBe('TLS 1.3');
    expect(response.remoteAddress?.port).toBe(443);
  });

  it('treats NetworkInitiator and NetworkTiming as opaque unknown types', () => {
    const initiator: NetworkInitiator = { type: 'parser', url: TEST_URLS.root };
    const timing: NetworkTiming = { requestTime: 1, proxyStart: -1 };

    // These are typed as `unknown`, so they accept any shape
    expect(initiator).toBeDefined();
    expect(timing).toBeDefined();
  });
});
