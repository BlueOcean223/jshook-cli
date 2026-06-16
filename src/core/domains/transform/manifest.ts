import type { DomainManifest, CoreDomainContext } from '@core/domains/shared/registry';
import { defineMethodRegistrations, toolLookup } from '@core/domains/shared/registry';
import { transformTools } from '@core/domains/transform/definitions';
import type { TransformToolHandlers } from '@core/domains/transform/index';

const DOMAIN = 'transform' as const;
const DEP_KEY = 'transformHandlers' as const;
type H = TransformToolHandlers;
const t = toolLookup(transformTools);
const SEARCH_PROFILES = ['search', 'workflow', 'full'] as const;
const registrations = defineMethodRegistrations<H, (typeof transformTools)[number]['name']>({
  domain: DOMAIN,
  depKey: DEP_KEY,
  lookup: t,
  entries: [
    {
      tool: 'ast_transform_preview',
      method: 'handleAstTransformPreview',
      profiles: SEARCH_PROFILES,
    },
    { tool: 'ast_transform_chain', method: 'handleAstTransformChain' },
    { tool: 'ast_transform_apply', method: 'handleAstTransformApply' },
    { tool: 'crypto_extract_standalone', method: 'handleCryptoExtractStandalone' },
    { tool: 'crypto_test_harness', method: 'handleCryptoTestHarness', profiles: SEARCH_PROFILES },
    { tool: 'crypto_compare', method: 'handleCryptoCompare', profiles: SEARCH_PROFILES },
    { tool: 'transform_workbench', method: 'handleTransformWorkbench', profiles: SEARCH_PROFILES },
  ],
});

async function ensure(ctx: CoreDomainContext): Promise<H> {
  const { CodeCollector } = await import('@core/domains/shared/modules/collector');
  const { TransformToolHandlers } = await import('@core/domains/transform/index');
  if (!ctx.collector) {
    ctx.collector = new CodeCollector(ctx.config.puppeteer);
    void ctx.registerCaches?.();
  }
  if (!ctx.transformHandlers) ctx.transformHandlers = new TransformToolHandlers(ctx.collector);
  return ctx.transformHandlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  profiles: ['full'],
  ensure,
  registrations,
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
