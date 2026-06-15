import type { DomainManifest, CoreDomainContext } from '@core/domains/shared/registry';
import {
  defineMethodRegistrations,
  ensureBrowserCore,
  toolLookup,
} from '@core/domains/shared/registry';
import { canvasTools } from '@core/domains/canvas/definitions';
import { skiaTools } from '@core/domains/canvas/skia/definitions';
import type { CanvasToolHandlers } from '@core/domains/canvas/handlers';
import type { SkiaCaptureHandlers } from '@core/domains/canvas/skia';
import { asToolResponse } from '@core/domains/shared/response';
import type { ReverseEvidenceGraph } from '@core/evidence/ReverseEvidenceGraph';
import type { CanvasDomainDependencies } from '@core/domains/canvas/dependencies';

const DOMAIN = 'canvas' as const;
const DEP_KEY = 'canvasHandlers' as const;
const SKIA_DEP_KEY = 'skiaCaptureHandlers' as const;
type H = CanvasToolHandlers;
type SK = SkiaCaptureHandlers;
const t = toolLookup([...canvasTools, ...skiaTools]);
const registrations = defineMethodRegistrations<H, (typeof canvasTools)[number]['name']>({
  domain: DOMAIN,
  depKey: DEP_KEY,
  lookup: t,
  entries: [
    { tool: 'canvas_engine_fingerprint', method: 'handleFingerprint', profiles: ['full'] },
    { tool: 'canvas_scene_dump', method: 'handleSceneDump', profiles: ['full'] },
    { tool: 'canvas_pick_object_at_point', method: 'handlePick', profiles: ['full'] },
    { tool: 'canvas_trace_click_handler', method: 'handleTraceClick', profiles: ['full'] },
  ],
});
const skiaRegistrations = defineMethodRegistrations<SK, (typeof skiaTools)[number]['name']>({
  domain: DOMAIN,
  depKey: SKIA_DEP_KEY,
  lookup: t,
  wrapResult: asToolResponse,
  entries: [
    { tool: 'skia_detect_renderer', method: 'handleSkiaDetectRenderer' },
    { tool: 'skia_extract_scene', method: 'handleSkiaExtractScene' },
    { tool: 'skia_correlate_objects', method: 'handleSkiaCorrelateObjects' },
  ],
});

function getDomainInstance<T>(ctx: CoreDomainContext, key: string): T | undefined {
  const direct = ctx[key] as T | undefined;
  if (direct !== undefined) {
    return direct;
  }
  if (typeof ctx.getDomainInstance === 'function') {
    return ctx.getDomainInstance<T>(key);
  }
  return undefined;
}

function setDomainInstance(ctx: CoreDomainContext, key: string, value: unknown): void {
  if (typeof ctx.setDomainInstance === 'function') {
    ctx.setDomainInstance(key, value);
  }
  ctx[key] = value;
}

async function ensure(ctx: CoreDomainContext): Promise<H> {
  const { DebuggerManager } = await import('@core/domains/shared/modules');
  const { TraceRecorder } = await import('@modules/trace/TraceRecorder');
  const { ReverseEvidenceGraph } = await import('@core/evidence/ReverseEvidenceGraph');
  const { CanvasToolHandlers, SkiaCaptureHandlers } = await import('@core/domains/canvas/index');

  await ensureBrowserCore(ctx);
  if (!ctx.debuggerManager) ctx.debuggerManager = new DebuggerManager(ctx.collector!);
  if (!ctx.traceRecorder) ctx.traceRecorder = new TraceRecorder();
  let graph = getDomainInstance<ReverseEvidenceGraph>(ctx, 'evidenceGraph');
  if (!graph) {
    graph = new ReverseEvidenceGraph();
    setDomainInstance(ctx, 'evidenceGraph', graph);
  }
  let canvasHandlers = ctx[DEP_KEY] as H | undefined;
  if (!canvasHandlers) {
    const deps: CanvasDomainDependencies = {
      pageController: ctx.pageController!,
      debuggerManager: ctx.debuggerManager,
      traceRecorder: ctx.traceRecorder,
      evidenceStore: graph,
    };
    canvasHandlers = new CanvasToolHandlers(deps);
    ctx[DEP_KEY] = canvasHandlers;
  }
  if (!ctx[SKIA_DEP_KEY]) {
    ctx[SKIA_DEP_KEY] = new SkiaCaptureHandlers({
      pageController: ctx.pageController ?? null,
      eventBus: ctx.eventBus,
    });
  }
  return canvasHandlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  secondaryDepKeys: ['skiaCaptureHandlers'],
  profiles: ['workflow', 'full'],
  ensure,

  workflowRule: {
    patterns: [
      /(canvas|scene|engine|game).*(pick|dump|trace|reverse)/i,
      /(canvas|webgl|webgpu|scene).*(graph|tree|node)/i,
      /(laya|pixi|phaser|cocos|unity).*(reverse|scene|dump|hook)/i,
      /\b(skia|gpu|render(er)?|scene\s?(tree|graph)|draw\s?call|raster|paint|layer)\b/i,
      /skia.*(render|detect|scene)/i,
      /gpu.*backend/i,
    ],
    priority: 80,
    tools: [
      'canvas_engine_fingerprint',
      'canvas_scene_dump',
      'canvas_pick_object_at_point',
      'canvas_trace_click_handler',
      'skia_detect_renderer',
      'skia_extract_scene',
      'skia_correlate_objects',
    ],
    hint: 'Canvas/Skia reverse: fingerprint engine → dump scene tree → pick object at point → trace click; or detect Skia GPU backend → extract scene → correlate with JS objects.',
  },

  prerequisites: {
    canvas_engine_fingerprint: [
      {
        condition: 'Browser must be running',
        fix: 'Call browser_launch or browser_attach first',
      },
    ],
    canvas_scene_dump: [
      {
        condition: 'Browser must be running',
        fix: 'Call browser_launch or browser_attach first',
      },
    ],
    canvas_pick_object_at_point: [
      {
        condition: 'Browser must be running',
        fix: 'Call browser_launch or browser_attach first',
      },
    ],
    canvas_trace_click_handler: [
      {
        condition: 'Debugger must be enabled',
        fix: "Call debugger_lifecycle({ action: 'enable' }) first",
      },
    ],
    skia_detect_renderer: [
      {
        condition: 'Browser must be running with CDP attached',
        fix: 'Call browser_launch or browser_attach first',
      },
    ],
    skia_extract_scene: [
      {
        condition: 'Browser must be running with CDP attached',
        fix: 'Call browser_launch or browser_attach first',
      },
    ],
    skia_correlate_objects: [
      {
        condition: 'V8 heap snapshot should be available for robust matching',
        fix: 'Run v8_heap_snapshot_capture before correlation',
      },
    ],
  },

  toolDependencies: [
    {
      from: 'skia_correlate_objects',
      to: 'v8_heap_snapshot_capture',
      relation: 'precedes',
      weight: 0.6,
    },
  ],

  registrations: [...registrations, ...skiaRegistrations],
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
