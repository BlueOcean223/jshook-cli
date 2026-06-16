import type { DomainManifest, CoreDomainContext } from '@core/domains/shared/registry';
import {
  defineMethodRegistrations,
  ensureBrowserCore,
  toolLookup,
} from '@core/domains/shared/registry';
import { encodingTools } from '@core/domains/encoding/definitions';
import type { EncodingToolHandlers } from '@core/domains/encoding/index';

const DOMAIN = 'encoding' as const;
const DEP_KEY = 'encodingHandlers' as const;
type H = EncodingToolHandlers;
const t = toolLookup(encodingTools);
const SEARCH_PROFILES = ['search', 'workflow', 'full'] as const;
const registrations = defineMethodRegistrations<H, (typeof encodingTools)[number]['name']>({
  domain: DOMAIN,
  depKey: DEP_KEY,
  lookup: t,
  entries: [
    {
      tool: 'binary_detect_format',
      method: 'handleBinaryDetectFormat',
      profiles: SEARCH_PROFILES,
    },
    { tool: 'binary_decode', method: 'handleBinaryDecode', profiles: SEARCH_PROFILES },
    { tool: 'binary_encode', method: 'handleBinaryEncode', profiles: SEARCH_PROFILES },
    {
      tool: 'binary_entropy_analysis',
      method: 'handleBinaryEntropyAnalysis',
      profiles: SEARCH_PROFILES,
    },
    { tool: 'protobuf_decode_raw', method: 'handleProtobufDecodeRaw', profiles: SEARCH_PROFILES },
  ],
});

async function ensure(ctx: CoreDomainContext): Promise<H> {
  const { EncodingToolHandlers } = await import('@core/domains/encoding/index');
  await ensureBrowserCore(ctx);
  if (!ctx.encodingHandlers) {
    ctx.encodingHandlers = new EncodingToolHandlers(
      ctx.collector!,
      async (requestId) => ctx.consoleMonitor?.getResponseBody(requestId) ?? null,
    );
  }
  return ctx.encodingHandlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  profiles: ['workflow', 'full'],
  ensure,
  registrations,
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
