import { describe, expect, it, vi } from 'vitest';

import { HookHandlers } from '@core/domains/memory/handlers/hooks';
import { IntegrityHandlers } from '@core/domains/memory/handlers/integrity';
import type { ToolResponse } from '@core/domains/shared/ResponseBuilder';
import type { AntiCheatDetector } from '@native/AntiCheatDetector';
import type { CodeInjector } from '@native/CodeInjector';

function parseResponse(response: ToolResponse) {
  const text = response.content.find((item): item is { type: 'text'; text: string } => {
    return item.type === 'text' && typeof (item as { text?: unknown }).text === 'string';
  })?.text;
  return JSON.parse(text ?? '{}') as Record<string, unknown>;
}

describe('memory platform guards', () => {
  it('returns a clear failure when hardware breakpoints are unavailable', async () => {
    const handlers = new HookHandlers(null, {} as CodeInjector);

    const response = await handlers.handleBreakpointList({});

    expect(parseResponse(response)).toMatchObject({
      success: false,
      error: expect.stringContaining('only supported on Windows'),
    });
  });

  it('returns a clear failure when speedhack support is unavailable', async () => {
    const handlers = new IntegrityHandlers(null, null, null, null);

    const response = await handlers.handleSpeedhackApply({ pid: 1234, speed: 2 });

    expect(parseResponse(response)).toMatchObject({
      success: false,
      error: expect.stringContaining('Speedhack tools'),
    });
  });

  it('returns a clear failure when PE analysis support is unavailable', async () => {
    const handlers = new IntegrityHandlers(null, null, null, null);

    const response = await handlers.handleInlineHookDetect({ pid: 1234 });

    expect(parseResponse(response)).toMatchObject({
      success: false,
      error: expect.stringContaining('Inline hook detection'),
    });
  });

  it('truncates guard page results using maxRegions', async () => {
    const antiCheatDetector = {
      scanGuardPages: vi.fn().mockResolvedValue({
        guardPages: [{ address: '0x1000' }, { address: '0x2000' }],
        stats: { truncated: false, scannedRegions: 2, durationMs: 1 },
      }),
    } as unknown as AntiCheatDetector;
    const handlers = new IntegrityHandlers(null, null, null, antiCheatDetector);

    const response = await handlers.handleGuardPages({ pid: 1234, maxRegions: 1 });
    const payload = parseResponse(response);

    expect(payload).toMatchObject({
      success: true,
      count: 1,
      truncated: true,
    });
    expect(antiCheatDetector.scanGuardPages).toHaveBeenCalledWith(1234);
  });

  it('truncates integrity section results using maxSections', async () => {
    const antiCheatDetector = {
      scanIntegrity: vi.fn().mockResolvedValue({
        sections: [
          { name: '.text', isModified: true },
          { name: '.rdata', isModified: false },
        ],
        stats: { truncated: false, scannedSections: 2, scannedModules: 1 },
      }),
    } as unknown as AntiCheatDetector;
    const handlers = new IntegrityHandlers(null, null, null, antiCheatDetector);

    const response = await handlers.handleIntegrityCheck({ pid: 1234, maxSections: 1 });

    expect(parseResponse(response)).toMatchObject({
      success: true,
      totalChecked: 1,
      modifiedCount: 1,
      truncated: true,
    });
    expect(antiCheatDetector.scanIntegrity).toHaveBeenCalledWith(1234, undefined);
  });
});
