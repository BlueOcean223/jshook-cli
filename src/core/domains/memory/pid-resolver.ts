import type { UnifiedProcessManager } from '@core/domains/shared/modules/native';
import type { RendererPidRuntimeContext } from '@core/runtime/renderer-pid';
import { resolvePidOrAttachedRenderer } from '@core/runtime/renderer-pid';

export async function resolveMemoryDomainPid(
  pid: unknown,
  processManager: UnifiedProcessManager,
  ctx?: RendererPidRuntimeContext | null,
): Promise<number> {
  return await resolvePidOrAttachedRenderer(pid, processManager, ctx);
}
