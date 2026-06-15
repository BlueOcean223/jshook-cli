import type { CoreTool } from '@core/tools/types';
import { fridaTools } from './definitions/frida-tools';
import { rawSocketTools } from './definitions/raw-socket-tools';
import { sessionTools } from './definitions/session-tools';
import { tlsAnalysisTools } from './definitions/tls-analysis-tools';
import { websocketTools } from './definitions/websocket-tools';

export const boringsslInspectorTools: CoreTool[] = [
  ...tlsAnalysisTools,
  ...sessionTools,
  ...websocketTools,
  ...fridaTools,
  ...rawSocketTools,
];
