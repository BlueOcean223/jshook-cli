/**
 * Raw HTTP/HTTP2/DNS/RTT handlers — facade over focused sub-handlers.
 */

import type { CoreEventMap, EventBus } from '@core/events/event-bus';
import { RawDnsHttpHandlers } from './raw-dns-http-handlers';
import { RawHttp2Handlers } from './raw-http2-handlers';
import { RawLatencyHandlers } from './raw-latency-handlers';

export class RawHandlers extends RawLatencyHandlers {
  private readonly dnsHttp: RawDnsHttpHandlers;
  private readonly http2: RawHttp2Handlers;

  constructor(eventBus?: EventBus<CoreEventMap>) {
    super(eventBus);
    this.dnsHttp = new RawDnsHttpHandlers(eventBus);
    this.http2 = new RawHttp2Handlers(eventBus);
  }

  handleDnsResolve(args: Record<string, unknown>) {
    return this.dnsHttp.handleDnsResolve(args);
  }

  handleDnsReverse(args: Record<string, unknown>) {
    return this.dnsHttp.handleDnsReverse(args);
  }

  handleDnsProbe(args: Record<string, unknown>) {
    return this.dnsHttp.handleDnsProbe(args);
  }

  handleDnsCnameChain(args: Record<string, unknown>) {
    return this.dnsHttp.handleDnsCnameChain(args);
  }

  handleDnsBulkResolve(args: Record<string, unknown>) {
    return this.dnsHttp.handleDnsBulkResolve(args);
  }

  handleHttpRequestBuild(args: Record<string, unknown>) {
    return this.dnsHttp.handleHttpRequestBuild(args);
  }

  handleHttpPlainRequest(args: Record<string, unknown>) {
    return this.dnsHttp.handleHttpPlainRequest(args);
  }

  handleHttp2Probe(args: Record<string, unknown>) {
    return this.http2.handleHttp2Probe(args);
  }

  handleHttp2FrameBuild(args: Record<string, unknown>) {
    return this.http2.handleHttp2FrameBuild(args);
  }
}
