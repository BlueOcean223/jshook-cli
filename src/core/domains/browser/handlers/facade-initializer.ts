import type { CodeCollector } from '@core/domains/shared/modules/collector';
import type { PageController } from '@core/domains/shared/modules/collector';

import type { ScriptManager } from '@core/domains/shared/modules';
import type { ConsoleMonitor } from '@core/domains/shared/modules/collector';
import type { CoreEventMap, EventBus } from '@core/events/event-bus';
import { type AICaptchaDetector } from '@core/domains/shared/modules';
import { type DetailedDataManager } from '@utils/DetailedDataManager';
import { type CamoufoxBrowserManager } from '@core/domains/shared/modules';
import { BrowserControlHandlers } from '@core/domains/browser/handlers/browser-control';
import { CamoufoxBrowserHandlers } from '@core/domains/browser/handlers/camoufox-browser';
import { PageNavigationHandlers } from '@core/domains/browser/handlers/page-navigation';
import { PageInteractionHandlers } from '@core/domains/browser/handlers/page-interaction';
import { PageEvaluationHandlers } from '@core/domains/browser/handlers/page-evaluation';
import { PageDataHandlers } from '@core/domains/browser/handlers/page-data';

import { ConsoleHandlers } from '@core/domains/browser/handlers/console-handlers';
import { ScriptManagementHandlers } from '@core/domains/browser/handlers/script-management';
import { CaptchaHandlers } from '@core/domains/browser/handlers/captcha-handlers';
import { StealthInjectionHandlers } from '@core/domains/browser/handlers/stealth-injection';
import { FrameworkStateHandlers } from '@core/domains/browser/handlers/framework-state';
import { IndexedDBDumpHandlers } from '@core/domains/browser/handlers/indexeddb-dump';
import { JSHeapSearchHandlers } from '@core/domains/browser/handlers/js-heap';
import { TabWorkflowHandlers } from '@core/domains/browser/handlers/tab-workflow';
import { DetailedDataHandlers } from '@core/domains/browser/handlers/detailed-data';
import { TargetEvaluationHandlers } from '@core/domains/browser/handlers/target-evaluation';
import { TargetControlHandlers } from '@core/domains/browser/handlers/target-control';
import { JsdomHandlers } from '@core/domains/browser/handlers/jsdom-tools';
import { TabRegistry } from '@modules/browser/TabRegistry';
import type { BrowserAttachRuntimeSnapshot } from '@core/runtime/renderer-pid';

export interface BrowserHandlerModuleInitDeps {
  collector: CodeCollector;
  pageController: PageController;

  scriptManager: ScriptManager;
  consoleMonitor: ConsoleMonitor;
  captchaDetector: AICaptchaDetector;
  detailedDataManager: DetailedDataManager;
  getActiveDriver: () => 'chrome' | 'camoufox';
  getCamoufoxPage: () => Promise<unknown>;
  getCamoufoxManager: () => CamoufoxBrowserManager | null;
  setCamoufoxManager: (manager: CamoufoxBrowserManager | null) => void;
  closeCamoufox: () => Promise<void>;
  getAutoDetectCaptcha: () => boolean;
  getAutoSwitchHeadless: () => boolean;
  getCaptchaTimeout: () => number;
  setAutoDetectCaptcha: (value: boolean) => void;
  setAutoSwitchHeadless: (value: boolean) => void;
  setCaptchaTimeout: (value: number) => void;
  getTabRegistry?: () => TabRegistry;
  eventBus?: EventBus<CoreEventMap>;
  onBrowserAttachStateChanged?: (snapshot: Partial<BrowserAttachRuntimeSnapshot>) => void;
}

export interface BrowserHandlerModules {
  tabRegistry: TabRegistry;
  browserControl: BrowserControlHandlers;
  targetControl: TargetControlHandlers;
  camoufoxBrowser: CamoufoxBrowserHandlers;
  pageNavigation: PageNavigationHandlers;
  pageInteraction: PageInteractionHandlers;
  pageEvaluation: PageEvaluationHandlers;
  targetEvaluation: TargetEvaluationHandlers;
  pageData: PageDataHandlers;

  consoleHandlers: ConsoleHandlers;
  scriptManagement: ScriptManagementHandlers;
  captchaHandlers: CaptchaHandlers;
  stealthInjection: StealthInjectionHandlers;
  frameworkState: FrameworkStateHandlers;
  indexedDBDump: IndexedDBDumpHandlers;
  jsHeapSearch: JSHeapSearchHandlers;
  tabWorkflow: TabWorkflowHandlers;
  detailedData: DetailedDataHandlers;
  jsdomHandlers: JsdomHandlers;
}

export function initializeBrowserHandlerModules(
  deps: BrowserHandlerModuleInitDeps,
): BrowserHandlerModules {
  const commonDeps = {
    getActiveDriver: deps.getActiveDriver,
    getCamoufoxPage: deps.getCamoufoxPage,
  };

  const tabRegistry = new TabRegistry();
  const getTabRegistry = deps.getTabRegistry ?? (() => tabRegistry);
  const targetControl = new TargetControlHandlers({
    collector: deps.collector,
    consoleMonitor: deps.consoleMonitor,
    getTabRegistry,
  });

  return {
    tabRegistry,
    targetControl,

    browserControl: new BrowserControlHandlers({
      collector: deps.collector,
      pageController: deps.pageController,
      consoleMonitor: deps.consoleMonitor,
      getActiveDriver: deps.getActiveDriver,
      getCamoufoxManager: deps.getCamoufoxManager,
      getCamoufoxPage: deps.getCamoufoxPage,
      getTabRegistry,
      clearAttachedTargetContext: (context) => targetControl.clearAttachedTargetContext(context),
      onBrowserAttachStateChanged: deps.onBrowserAttachStateChanged,
    }),

    camoufoxBrowser: new CamoufoxBrowserHandlers({
      getCamoufoxManager: deps.getCamoufoxManager,
      setCamoufoxManager: deps.setCamoufoxManager,
      closeCamoufox: deps.closeCamoufox,
    }),

    pageNavigation: new PageNavigationHandlers({
      pageController: deps.pageController,
      consoleMonitor: deps.consoleMonitor,
      getTabRegistry,
      eventBus: deps.eventBus,
      onBrowserAttachStateChanged: deps.onBrowserAttachStateChanged,
      ...commonDeps,
    }),

    pageInteraction: new PageInteractionHandlers({
      pageController: deps.pageController,
      ...commonDeps,
    }),

    pageEvaluation: new PageEvaluationHandlers({
      pageController: deps.pageController,
      detailedDataManager: deps.detailedDataManager,
      ...commonDeps,
    }),

    targetEvaluation: new TargetEvaluationHandlers({
      pageController: deps.pageController,
      detailedDataManager: deps.detailedDataManager,
    }),

    pageData: new PageDataHandlers({
      pageController: deps.pageController,
      ...commonDeps,
    }),

    consoleHandlers: new ConsoleHandlers({
      consoleMonitor: deps.consoleMonitor,
      detailedDataManager: deps.detailedDataManager,
    }),

    scriptManagement: new ScriptManagementHandlers({
      scriptManager: deps.scriptManager,
      detailedDataManager: deps.detailedDataManager,
    }),

    captchaHandlers: new CaptchaHandlers({
      pageController: deps.pageController,
      captchaDetector: deps.captchaDetector,
      autoDetectCaptcha: deps.getAutoDetectCaptcha(),
      autoSwitchHeadless: deps.getAutoSwitchHeadless(),
      captchaTimeout: deps.getCaptchaTimeout(),
      setAutoDetectCaptcha: deps.setAutoDetectCaptcha,
      setAutoSwitchHeadless: deps.setAutoSwitchHeadless,
      setCaptchaTimeout: deps.setCaptchaTimeout,
    }),

    stealthInjection: new StealthInjectionHandlers({
      pageController: deps.pageController,
      ...commonDeps,
    }),

    frameworkState: new FrameworkStateHandlers({
      getActivePage: () => deps.collector.getActivePage(),
    }),

    indexedDBDump: new IndexedDBDumpHandlers({
      getActivePage: () => deps.collector.getActivePage(),
    }),

    jsHeapSearch: new JSHeapSearchHandlers({
      getActivePage: () => deps.collector.getActivePage(),
      getActiveDriver: deps.getActiveDriver,
    }),

    tabWorkflow: new TabWorkflowHandlers({
      getActiveDriver: deps.getActiveDriver,
      getCamoufoxPage: deps.getCamoufoxPage,
      getPageController: () => deps.pageController,
      getTabRegistry,
    }),

    detailedData: new DetailedDataHandlers({
      detailedDataManager: deps.detailedDataManager,
    }),

    jsdomHandlers: new JsdomHandlers(),
  };
}
