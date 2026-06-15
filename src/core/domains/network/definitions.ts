import type { CoreTool } from '@core/tools/types';
import { analysisTools } from './definitions/analysis-tools';
import { captureTools } from './definitions/capture-tools';
import { consoleTools } from './definitions/console-tools';
import { probeTools } from './definitions/probe-tools';
import { transportTools } from './definitions/transport-tools';

export const advancedTools: CoreTool[] = [
  ...captureTools,
  ...consoleTools,
  ...transportTools,
  ...analysisTools,
  ...probeTools,
];
