import type { DebuggerManager } from '@core/domains/shared/modules';
import { argString } from '@core/domains/shared/parse-args';

interface BreakpointExceptionHandlersDeps {
  debuggerManager: DebuggerManager;
}

export class BreakpointExceptionHandlers {
  constructor(private deps: BreakpointExceptionHandlersDeps) {}

  async handleBreakpointSetOnException(args: Record<string, unknown>) {
    const state = argString(args, 'state', 'none') as 'none' | 'uncaught' | 'all';

    await this.deps.debuggerManager.setPauseOnExceptions(state);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              success: true,
              message: `Pause on exceptions set to: ${state}`,
              state,
            },
            null,
            2,
          ),
        },
      ],
    };
  }
}
