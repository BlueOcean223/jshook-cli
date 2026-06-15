/**
 * SandboxToolHandlers — QuickJS sandbox execution (merged from the former sandbox domain).
 */

import { QuickJSSandbox } from '@core/sandbox/QuickJSSandbox';
import { ToolBridge, type ToolBridgeContext } from '@core/sandbox/ToolBridge';
import { SessionScratchpad } from '@core/sandbox/SessionScratchpad';
import { executeWithRetry } from '@core/sandbox/AutoCorrectionLoop';
import type { SandboxOptions, SandboxResult } from '@core/sandbox/types';
import { SANDBOX_MAX_TIMEOUT_MS } from '@src/constants';

export class SandboxToolHandlers {
  private readonly ctx: ToolBridgeContext;
  private readonly scratchpad = new SessionScratchpad();

  constructor(ctx: ToolBridgeContext) {
    this.ctx = ctx;
  }

  async handleExecuteSandboxScript(args: Record<string, unknown>): Promise<unknown> {
    const code = args.code as string;
    const sessionId = (args.sessionId as string | undefined) ?? undefined;
    const timeoutMs = (args.timeoutMs as number | undefined) ?? undefined;
    const autoCorrect = (args.autoCorrect as boolean | undefined) ?? false;

    if (!code || typeof code !== 'string') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ ok: false, error: 'code parameter is required' }),
          },
        ],
      };
    }

    // Create a fresh sandbox for this execution
    const sandbox = new QuickJSSandbox();

    // Attach host tool bridge for sandbox tool invocation.
    const bridge = new ToolBridge(this.ctx);
    sandbox.setBridge(bridge);

    // Build sandbox options
    const options: SandboxOptions = {};
    if (timeoutMs !== undefined) {
      // SECURITY: Cap timeout to prevent DoS via infinite values
      const MAX_TIMEOUT = SANDBOX_MAX_TIMEOUT_MS; // hard ceiling
      options.timeoutMs = Math.min(
        Math.max(1, Number.isFinite(timeoutMs) ? timeoutMs : 0),
        MAX_TIMEOUT,
      );
    }
    if (sessionId) {
      options.sessionId = sessionId;
      // Inject scratchpad state as globals
      const scratchpadState = this.scratchpad.getAll(sessionId);
      options.globals = {
        ...options.globals,
        __scratchpad: scratchpadState,
      };
    }

    let result: SandboxResult;

    if (autoCorrect) {
      result = await executeWithRetry(sandbox, code, options);
    } else {
      result = await sandbox.execute(code, options);
    }

    // Persist scratchpad updates if session is active
    if (sessionId && result.ok && result.output && typeof result.output === 'object') {
      const output = result.output as Record<string, unknown>;
      if (output.__scratchpad && typeof output.__scratchpad === 'object') {
        for (const [k, v] of Object.entries(output.__scratchpad as Record<string, unknown>)) {
          this.scratchpad.set(sessionId, k, v);
        }
      }
    }

    const summary = [
      `**Status:** ${result.ok ? '✓ Success' : '✗ Failed'}`,
      result.timedOut ? '**Timed out:** yes' : '',
      `**Duration:** ${result.durationMs}ms`,
      result.logs.length > 0
        ? `**Console output:**\n\`\`\`\n${result.logs.join('\n')}\n\`\`\``
        : '',
      result.output !== undefined ? `**Result:** ${JSON.stringify(result.output)}` : '',
      result.error ? `**Error:** ${result.error}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      content: [{ type: 'text', text: summary }],
    };
  }
}
