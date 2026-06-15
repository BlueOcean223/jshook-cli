export interface BrowserAttachRuntimeSnapshot {
  endpoint?: string | null;
  selectedIndex?: number | null;
  selectedUrl?: string | null;
  selectedTitle?: string | null;
  selectedTargetId?: string | null;
  browserPid?: number | null;
  rendererPid?: number | null;
  attachedAt?: string | null;
}

export interface BrowserAttachRuntimeState {
  getBrowserAttach(): BrowserAttachRuntimeSnapshot;
  setBrowserAttach(snapshot: Partial<BrowserAttachRuntimeSnapshot>): void;
}

export interface RendererPidRuntimeContext {
  getDomainInstance?<T>(key: string): T | undefined;
}

export interface RendererProcessCandidate {
  pid: number;
  parentPid?: number | null;
  commandLine?: string | null;
  windowTitle?: string | null;
}

export interface BrowserProcessesSnapshot {
  rendererProcesses?: RendererProcessCandidate[];
}

export interface RendererPidProcessManager {
  findBrowserProcesses(): Promise<BrowserProcessesSnapshot | null | undefined>;
}

function normalizeUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') {
    return null;
  }
  const trimmed = url.trim();
  return trimmed.length > 0 && trimmed !== 'about:blank' ? trimmed : null;
}

export function getBrowserAttachRuntimeState(
  ctx?: RendererPidRuntimeContext | null,
): BrowserAttachRuntimeState | null {
  if (!ctx || typeof ctx.getDomainInstance !== 'function') {
    return null;
  }
  return ctx.getDomainInstance<BrowserAttachRuntimeState>('serverRuntimeState') ?? null;
}

export async function resolveAttachedRendererPid(
  processManager: RendererPidProcessManager,
  ctx?: RendererPidRuntimeContext | null,
): Promise<number | null> {
  const runtimeState = getBrowserAttachRuntimeState(ctx);
  const browserAttach = runtimeState?.getBrowserAttach();
  const cachedRendererPid = browserAttach?.rendererPid ?? null;
  if (cachedRendererPid && Number.isInteger(cachedRendererPid) && cachedRendererPid > 0) {
    return cachedRendererPid;
  }

  const browserPid = browserAttach?.browserPid ?? null;
  const selectedUrl = normalizeUrl(browserAttach?.selectedUrl);
  const selectedTitle = browserAttach?.selectedTitle?.trim() || null;
  if (!browserPid) {
    return null;
  }

  const browserProcesses = await processManager.findBrowserProcesses();
  if (!browserProcesses?.rendererProcesses?.length) {
    return null;
  }

  const rendererCandidates = browserProcesses.rendererProcesses.filter(
    (process) => process.parentPid === browserPid || !process.parentPid,
  );
  const candidates =
    rendererCandidates.length > 0 ? rendererCandidates : browserProcesses.rendererProcesses;

  let resolvedPid: number | null = null;
  if (selectedUrl || selectedTitle) {
    for (const process of candidates) {
      const commandLine = process.commandLine?.toLowerCase() ?? '';
      const processUrlMatch = selectedUrl ? commandLine.includes(selectedUrl.toLowerCase()) : false;
      const processTitleMatch =
        selectedTitle && process.windowTitle
          ? process.windowTitle.toLowerCase().includes(selectedTitle.toLowerCase())
          : false;
      if (processUrlMatch || processTitleMatch) {
        resolvedPid = process.pid;
        break;
      }
    }
  }

  if (!resolvedPid) {
    resolvedPid = candidates[0]?.pid ?? null;
  }

  if (resolvedPid) {
    runtimeState?.setBrowserAttach({ rendererPid: resolvedPid, browserPid });
  }

  return resolvedPid;
}

export async function resolvePidOrAttachedRenderer(
  value: unknown,
  processManager: RendererPidProcessManager,
  ctx?: RendererPidRuntimeContext | null,
): Promise<number> {
  const numeric = Number(value);
  if (Number.isInteger(numeric) && numeric > 0) {
    return numeric;
  }
  if (value !== undefined && value !== null) {
    throw new Error(`Invalid PID: ${JSON.stringify(value)}`);
  }

  const attachedRendererPid = await resolveAttachedRendererPid(processManager, ctx);
  if (attachedRendererPid) {
    return attachedRendererPid;
  }

  throw new Error(
    'Invalid PID. Attach a browser first to auto-discover the current renderer PID, or provide pid explicitly.',
  );
}
