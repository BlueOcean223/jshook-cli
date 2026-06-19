import * as http from 'node:http';
import * as http2 from 'node:http2';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { replayRequest } from '@core/domains/network/replay';

const openServers: Array<http.Server | http2.Http2Server> = [];

function closeServer(server: http.Server | http2.Http2Server): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!server.listening) {
      resolve();
      return;
    }

    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function listen(server: http.Server | http2.Http2Server): Promise<string> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  openServers.push(server);
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port.toString()}`;
}

const localReplayAuthorization = {
  allowedHosts: ['127.0.0.1'],
  allowPrivateNetwork: true,
  allowInsecureHttp: true,
};

describe('replayRequest', () => {
  afterEach(async () => {
    const servers = openServers.splice(0);
    await Promise.all(servers.map((server) => closeServer(server)));
  });

  it('keeps the HTTP/1 replay path for non-HTTP/2 requests', async () => {
    let observedMethod = '';
    let observedBody = '';

    const server = http.createServer((request, response) => {
      observedMethod = request.method ?? '';
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        observedBody += chunk;
      });
      request.on('end', () => {
        response.writeHead(202, { 'content-type': 'text/plain', 'x-replayed': 'http1' });
        response.end('http1-ok');
      });
    });
    const origin = await listen(server);

    const result = await replayRequest(
      {
        url: `${origin}/submit`,
        method: 'POST',
        headers: { 'X-Test': 'one' },
        postData: 'payload',
      },
      {
        requestId: 'req-http1',
        dryRun: false,
        authorization: localReplayAuthorization,
      },
    );

    expect(result.dryRun).toBe(false);
    if (result.dryRun) {
      throw new Error('expected live replay result');
    }
    expect(result.status).toBe(202);
    expect(result.headers['x-replayed']).toBe('http1');
    expect(result.body).toBe('http1-ok');
    expect(result.bodyTruncated).toBe(false);
    expect(observedMethod).toBe('POST');
    expect(observedBody).toBe('payload');
  });

  it('replays h2c requests and bounds the captured response body', async () => {
    let observedMethod: unknown;
    let observedPath: unknown;
    let observedHeader: unknown;
    let observedBody = '';

    const server = http2.createServer();
    server.on('stream', (stream: http2.ServerHttp2Stream, headers) => {
      observedMethod = headers[':method'];
      observedPath = headers[':path'];
      observedHeader = headers['x-test'];
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        observedBody += chunk;
      });
      stream.on('end', () => {
        stream.respond({
          ':status': 201,
          'content-type': 'text/plain',
          'x-replayed': 'h2',
        });
        stream.end('abcdef');
      });
    });
    const origin = await listen(server);

    const result = await replayRequest(
      {
        url: `${origin}/h2?q=1`,
        method: 'POST',
        headers: { 'X-Test': 'two', ':path': '/ignored' },
        postData: 'h2-payload',
        protocol: 'h2c',
      },
      {
        requestId: 'req-h2',
        dryRun: false,
        authorization: localReplayAuthorization,
      },
      4,
    );

    expect(result.dryRun).toBe(false);
    if (result.dryRun) {
      throw new Error('expected live replay result');
    }
    expect(result.status).toBe(201);
    expect(result.statusText).toBe('OK');
    expect(result.headers['x-replayed']).toBe('h2');
    expect(result.body).toBe('abcd');
    expect(result.bodyTruncated).toBe(true);
    expect(observedMethod).toBe('POST');
    expect(observedPath).toBe('/h2?q=1');
    expect(observedHeader).toBe('two');
    expect(observedBody).toBe('h2-payload');
  });
});
