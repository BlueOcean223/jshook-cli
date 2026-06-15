import type { CoreDomainContext } from './context';
import { CodeCollector } from '@modules/collector/CodeCollector';
import { PageController } from '@modules/collector/PageController';
import { DOMInspector } from '@modules/collector/DOMInspector';
import { ScriptManager } from '@modules/debugger/ScriptManager';

let ConsoleMonitorClass: typeof import('@modules/monitor/ConsoleMonitor').ConsoleMonitor | null =
  null;

async function getConsoleMonitorClass() {
  if (!ConsoleMonitorClass) {
    const mod = await import('@modules/monitor/ConsoleMonitor');
    ConsoleMonitorClass = mod.ConsoleMonitor;
  }
  return ConsoleMonitorClass;
}

export async function ensureBrowserCore(ctx: CoreDomainContext): Promise<void> {
  if (!ctx.collector) {
    ctx.collector = new CodeCollector(ctx.config.puppeteer);
    void ctx.registerCaches?.();
  }
  if (!ctx.pageController) ctx.pageController = new PageController(ctx.collector);
  if (!ctx.domInspector) ctx.domInspector = new DOMInspector(ctx.collector);
  if (!ctx.scriptManager) ctx.scriptManager = new ScriptManager(ctx.collector);
  if (!ctx.consoleMonitor) {
    const CM = await getConsoleMonitorClass();
    ctx.consoleMonitor = new CM(ctx.collector);
  }
}
