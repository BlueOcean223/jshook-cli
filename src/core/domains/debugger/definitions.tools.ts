import type { CoreTool } from '@core/tools/types';
import { DEBUGGER_CORE_TOOLS } from '@core/domains/debugger/definitions.tools.core';
import { DEBUGGER_ADVANCED_TOOLS } from '@core/domains/debugger/definitions.tools.advanced';
import { antidebugTools } from '@core/domains/debugger/antidebug/definitions';

export const debuggerTools: CoreTool[] = [
  ...DEBUGGER_CORE_TOOLS,
  ...DEBUGGER_ADVANCED_TOOLS,
  ...antidebugTools,
];
