import type { CoreTool } from '@core/tools/types';
import { advancedBrowserToolDefinitions } from '@core/domains/browser/definitions.tools.advanced';
import { browserPageCoreTools } from '@core/domains/browser/definitions.tools.page-core';
import { browserPageSystemTools } from '@core/domains/browser/definitions.tools.page-system';
import { browserRuntimeTools } from '@core/domains/browser/definitions.tools.runtime';
import { browserSecurityStateTools } from '@core/domains/browser/definitions.tools.security';
import { behaviorTools } from '@core/domains/browser/definitions.tools.behavior';
import { browserJsdomToolDefinitions } from '@core/domains/browser/definitions.tools.jsdom';

export const browserTools: CoreTool[] = [
  ...browserRuntimeTools,
  ...browserPageCoreTools,
  ...browserPageSystemTools,
  ...browserSecurityStateTools,
  ...behaviorTools,
  ...browserJsdomToolDefinitions,
];

export { advancedBrowserToolDefinitions, browserJsdomToolDefinitions };
