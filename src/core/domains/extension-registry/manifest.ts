import type { DomainManifest, CoreDomainContext } from '@core/domains/shared/registry';
import { defineMethodRegistrations, toolLookup } from '@core/domains/shared/registry';
import { extensionRegistryTools } from './definitions';
import type { ExtensionRegistryHandlers } from './handlers';

const DOMAIN = 'extension-registry';
const DEP_KEY = 'extensionRegistryHandlers';
type H = ExtensionRegistryHandlers;
const t = toolLookup(extensionRegistryTools);
const registrations = defineMethodRegistrations<H, (typeof extensionRegistryTools)[number]['name']>(
  {
    domain: DOMAIN,
    depKey: DEP_KEY,
    lookup: t,
    entries: [
      { tool: 'extension_list_installed', method: 'handleListInstalled' },
      { tool: 'extension_execute_in_context', method: 'handleExecuteInContext' },
      { tool: 'extension_reload', method: 'handleReload' },
      { tool: 'extension_uninstall', method: 'handleUninstall' },
      { tool: 'webhook', method: 'handleWebhookDispatch' },
    ],
  },
);

function getExistingHandlers(ctx: CoreDomainContext): H | undefined {
  if (typeof ctx.getDomainInstance === 'function') {
    return ctx.getDomainInstance<H>(DEP_KEY);
  }
  return ctx.extensionRegistryHandlers as H | undefined;
}

function cacheHandlers(ctx: CoreDomainContext, handlers: H): void {
  if (typeof ctx.setDomainInstance === 'function') {
    ctx.setDomainInstance(DEP_KEY, handlers);
  }
  ctx.extensionRegistryHandlers = handlers;
}

async function ensure(ctx: CoreDomainContext): Promise<H> {
  const { ExtensionRegistryHandlers } = await import('./handlers');
  const existing = getExistingHandlers(ctx);
  if (existing) {
    return existing;
  }

  const handlers = new ExtensionRegistryHandlers();
  cacheHandlers(ctx, handlers);

  // Start webhook server on demand (lazy)
  void handlers.startWebhookServer().catch(() => undefined);

  return handlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  profiles: ['full'],
  ensure,
  registrations,
  workflowRule: {
    patterns: [
      /\b(extension|plugin|addon|webhook|c2|bluetooth|ble|hid|serial|esp32|registry)\b/i,
      /(install|uninstall|reload).*(extension|plugin)/i,
    ],
    priority: 70,
    tools: ['install_extension', 'extension_list_installed', 'webhook'],
    hint: 'Plugin + webhook C2 + BLE HID + serial flashing pipeline.',
  },
  prerequisites: {
    webhook: [
      {
        condition: 'Webhook listen port must be free',
        fix: 'Pick an unused port via the `port` argument or stop the conflicting service',
      },
    ],
  },
  toolDependencies: [
    { from: 'webhook', to: 'extension_list_installed', relation: 'suggests', weight: 0.5 },
  ],
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
