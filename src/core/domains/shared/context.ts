import type { CoreEventMap, EventBus } from '@core/events/event-bus';
import type { ToolHandlerDeps } from '@core/tools/contracts';
import type { ToolArgs, ToolResponse } from '@core/tools/types';
import type {
  CoreExtensionToolRecord,
  CoreMetaToolRecord,
  CoreWorkflowDescriptor,
  CoreWorkflowRuntimeRecord,
} from '@core/tools/router.types';
import type { CoreTool, ToolProfileId } from '@core/tools/types';
import type { ADBBridgeHandlers } from '@core/domains/adb-bridge';
import type { CoreAnalysisHandlers } from '@core/domains/analysis';
import type {
  ApkPackerHandlers,
  BinaryInstrumentHandlers,
  BinarySecretsHandlers,
} from '@core/domains/binary-instrument';
import type { BoringsslInspectorHandlers } from '@core/domains/boringssl-inspector';
import type { BrowserToolHandlers } from '@core/domains/browser';
import type { CanvasToolHandlers } from '@core/domains/canvas';
import type { SkiaCaptureHandlers } from '@core/domains/canvas/skia';
import type { CoordinationHandlers, SharedStateBoardHandlers } from '@core/domains/coordination';
import type { CrossDomainHandlers } from '@core/domains/cross-domain';
import type { DartInspectorHandlers } from '@core/domains/dart-inspector';
import type { AntiDebugToolHandlers, DebuggerToolHandlers } from '@core/domains/debugger';
import type { EncodingToolHandlers } from '@core/domains/encoding';
import type { ExtensionRegistryHandlers } from '@core/domains/extension-registry';
import type { ExploitDevHandlers } from '@core/domains/exploit-dev';
import type { GraphQLToolHandlers } from '@core/domains/graphql';
import type { InstrumentationHandlers } from '@core/domains/instrumentation';
import type { EvidenceHandlers } from '@core/domains/instrumentation/evidence/handlers';
import type { AIHookToolHandlers } from '@core/domains/instrumentation/hooks/ai-handlers';
import type { HookPresetToolHandlers } from '@core/domains/instrumentation/hooks/preset-handlers';
import type {
  CoreMaintenanceHandlers,
  ExtensionManagementHandlers,
  SandboxToolHandlers,
} from '@core/domains/maintenance';
import type { MemoryScanHandlers } from '@core/domains/memory';
import type { MojoIPCHandlers } from '@core/domains/mojo-ipc';
import type { AdvancedToolHandlers } from '@core/domains/network';
import type { NativeEmulatorHandlers } from '@core/domains/native-emulator';
import type { PlatformToolHandlers } from '@core/domains/platform';
import type { ProcessToolHandlers } from '@core/domains/process';
import type { ProtocolAnalysisHandlers } from '@core/domains/protocol-analysis';
import type { ProxyHandlers } from '@core/domains/proxy';
import type { SourcemapToolHandlers } from '@core/domains/sourcemap';
import type { StreamingToolHandlers } from '@core/domains/streaming';
import type { SyscallHookHandlers } from '@core/domains/syscall-hook';
import type { TraceToolHandlers } from '@core/domains/trace';
import type { TransformToolHandlers } from '@core/domains/transform';
import type { V8InspectorHandlers } from '@core/domains/v8-inspector';
import type { WebGPUHandlers } from '@core/domains/webgpu';
import type { WasmToolHandlers } from '@core/domains/wasm';
import type { WorkflowHandlers } from '@core/domains/workflow';
import type { MacroToolHandlers } from '@core/domains/workflow/macro';
import type { ReverseEvidenceGraph } from '@core/evidence/ReverseEvidenceGraph';
import type { EvidenceGraphBridge } from '@core/instrumentation/EvidenceGraphBridge';
import type { InstrumentationSessionManager } from '@core/instrumentation/InstrumentationSession';
import type { BrowserSessionCoordinator } from '@core/runtime/browser-session-coordinator';
import type { BrowserAttachRuntimeState } from '@core/runtime/renderer-pid';
import type { Config } from '@internal-types/index';
import type { CodeAnalyzer } from '@modules/analyzer/CodeAnalyzer';
import type { CodeCollector } from '@modules/collector/CodeCollector';
import type { DOMInspector } from '@modules/collector/DOMInspector';
import type { PageController } from '@modules/collector/PageController';
import type { CryptoDetector } from '@modules/crypto/CryptoDetector';
import type { AdvancedDeobfuscator } from '@modules/deobfuscator/AdvancedDeobfuscator';
import type { ASTOptimizer } from '@modules/deobfuscator/ASTOptimizer';
import type { Deobfuscator } from '@modules/deobfuscator/Deobfuscator';
import type { LlmSamplingBridge } from '@modules/deobfuscator/LLMDeobfuscator';
import type { ObfuscationDetector } from '@modules/detector/ObfuscationDetector';
import type { DebuggerManager } from '@modules/debugger/DebuggerManager';
import type { RuntimeInspector } from '@modules/debugger/RuntimeInspector';
import type { ScriptManager } from '@modules/debugger/ScriptManager';
import type { HookManager } from '@modules/hook/HookManager';
import type { ConsoleMonitor } from '@modules/monitor/ConsoleMonitor';
import type { TraceRecorder } from '@modules/trace/TraceRecorder';
import type { DetailedDataManager } from '@utils/DetailedDataManager';
import type { TokenBudgetManager } from '@utils/TokenBudgetManager';
import type { UnifiedCacheManager } from '@utils/UnifiedCacheManager';

interface RuntimeSnapshotSchedulerLike {
  notifyDirty(): void;
  register(path: string, source: unknown): void;
}

/**
 * Transitional protocol-neutral context shape used by domain factories.
 *
 * Domain handlers still consume a broad runtime object while protocol-specific
 * state is being separated from core services. The important boundary is that
 * domain factories no longer name or import server context types directly.
 */
export interface CoreDomainContext {
  config: Config;
  eventBus: EventBus<CoreEventMap>;
  handlerDeps: ToolHandlerDeps;
  tokenBudget: TokenBudgetManager;
  unifiedCache: UnifiedCacheManager;
  detailedData: DetailedDataManager;
  samplingBridge: LlmSamplingBridge;
  registerCaches?(): Promise<void> | void;
  getDomainInstance<T>(key: string): T | undefined;
  setDomainInstance(key: string, value: unknown): void;
  resolveEnabledDomains(tools: CoreTool[]): Set<string>;
  selectedTools: CoreTool[];
  enabledDomains: Set<string>;
  baseTier: ToolProfileId;
  activatedToolNames: Set<string>;
  extensionToolsByName: Map<string, CoreExtensionToolRecord>;
  extensionPluginsById: Map<string, unknown>;
  extensionPluginRuntimeById: Map<string, unknown>;
  metaToolsByName: Map<string, CoreMetaToolRecord>;
  extensionWorkflowsById: Map<string, CoreWorkflowDescriptor>;
  extensionWorkflowRuntimeById: Map<string, CoreWorkflowRuntimeRecord>;
  ensureWorkflowsLoaded?(): Promise<void>;
  executeToolWithTracking(name: string, args: ToolArgs): Promise<ToolResponse>;

  activationController?: unknown;
  collector?: CodeCollector;
  pageController?: PageController;
  domInspector?: DOMInspector;
  scriptManager?: ScriptManager;
  debuggerManager?: DebuggerManager;
  runtimeInspector?: RuntimeInspector;
  consoleMonitor?: ConsoleMonitor;
  browserHandlers?: BrowserToolHandlers;
  v8InspectorHandlers?: V8InspectorHandlers;
  webgpuHandlers?: WebGPUHandlers;
  boringsslInspectorHandlers?: BoringsslInspectorHandlers;
  skiaCaptureHandlers?: SkiaCaptureHandlers;
  canvasHandlers?: CanvasToolHandlers;
  binaryInstrumentHandlers?: BinaryInstrumentHandlers;
  binarySecretsHandlers?: BinarySecretsHandlers;
  apkPackerHandlers?: ApkPackerHandlers;
  adbBridgeHandlers?: ADBBridgeHandlers;
  mojoIpcHandlers?: MojoIPCHandlers;
  syscallHookHandlers?: SyscallHookHandlers;
  protocolAnalysisHandlers?: ProtocolAnalysisHandlers;
  extensionRegistryHandlers?: ExtensionRegistryHandlers;
  exploitDevHandlers?: ExploitDevHandlers;
  crossDomainHandlers?: CrossDomainHandlers;
  dartInspectorHandlers?: DartInspectorHandlers;
  debuggerHandlers?: DebuggerToolHandlers;
  advancedHandlers?: AdvancedToolHandlers;
  aiHookHandlers?: AIHookToolHandlers;
  hookPresetHandlers?: HookPresetToolHandlers;
  deobfuscator?: Deobfuscator;
  advancedDeobfuscator?: AdvancedDeobfuscator;
  astOptimizer?: ASTOptimizer;
  obfuscationDetector?: ObfuscationDetector;
  analyzer?: CodeAnalyzer;
  cryptoDetector?: CryptoDetector;
  hookManager?: HookManager;
  coreAnalysisHandlers?: CoreAnalysisHandlers;
  coreMaintenanceHandlers?: CoreMaintenanceHandlers;
  extensionManagementHandlers?: ExtensionManagementHandlers;
  sandboxHandlers?: SandboxToolHandlers;
  processHandlers?: ProcessToolHandlers;
  workflowHandlers?: WorkflowHandlers;
  macroHandlers?: MacroToolHandlers;
  wasmHandlers?: WasmToolHandlers;
  streamingHandlers?: StreamingToolHandlers;
  encodingHandlers?: EncodingToolHandlers;
  antidebugHandlers?: AntiDebugToolHandlers;
  graphqlHandlers?: GraphQLToolHandlers;
  platformHandlers?: PlatformToolHandlers;
  sourcemapHandlers?: SourcemapToolHandlers;
  transformHandlers?: TransformToolHandlers;
  coordinationHandlers?: CoordinationHandlers;
  sharedStateBoardHandlers?: SharedStateBoardHandlers;
  traceRecorder?: TraceRecorder;
  traceHandlers?: TraceToolHandlers;
  evidenceHandlers?: EvidenceHandlers;
  instrumentationHandlers?: InstrumentationHandlers;
  proxyHandlers?: ProxyHandlers;
  memoryScanHandlers?: MemoryScanHandlers;
  nativeEmulatorHandlers?: NativeEmulatorHandlers;
  browserSessionCoordinator?: BrowserSessionCoordinator;
  serverRuntimeState?: BrowserAttachRuntimeState;
  snapshotScheduler?: RuntimeSnapshotSchedulerLike;
  snapshotStateDir?: string;
  activeToolArgs?: ToolArgs;
  evidenceGraph?: ReverseEvidenceGraph;
  evidenceGraphBridge?: EvidenceGraphBridge;
  instrumentationSessionManager?: InstrumentationSessionManager;
}
