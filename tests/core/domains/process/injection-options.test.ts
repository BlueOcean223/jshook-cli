import { describe, expect, it, vi } from 'vitest';

import { InjectionHandlers } from '@core/domains/process/handlers/injection-handlers';
import type { ProcessHandlerDeps } from '@core/domains/process/handlers/shared-types';
import type { ProcessManagementHandlers } from '@core/domains/process/handlers/process-management';

function createHandlers(memoryManager: Record<string, unknown>) {
  return new InjectionHandlers(
    {
      memoryManager,
      processManager: {},
      auditTrail: {},
      platform: process.platform,
    } as unknown as ProcessHandlerDeps,
    {
      recordMemoryAudit: vi.fn(),
    } as unknown as ProcessManagementHandlers,
  );
}

describe('InjectionHandlers validation options', () => {
  it('passes DLL validation options to memory manager', async () => {
    const memoryManager = {
      injectDll: vi.fn().mockResolvedValue({ success: false, error: 'blocked' }),
    };
    const handlers = createHandlers(memoryManager);

    await handlers.handleInjectDll({
      pid: 1234,
      dllPath: '/tmp/payload.dll',
      confirmed: true,
      payloadHash: 'abc123',
      validationMode: 'strict',
    });

    expect(memoryManager.injectDll).toHaveBeenCalledWith(1234, '/tmp/payload.dll', {
      confirmed: true,
      payloadHash: 'abc123',
      validationMode: 'strict',
    });
  });

  it('passes shellcode validation options to memory manager', async () => {
    const memoryManager = {
      injectShellcode: vi.fn().mockResolvedValue({ success: false, error: 'blocked' }),
    };
    const handlers = createHandlers(memoryManager);

    await handlers.handleInjectShellcode({
      pid: 1234,
      shellcode: '9090',
      encoding: 'hex',
      confirmed: true,
      payloadHash: 'abc123',
      validationMode: 'permissive',
    });

    expect(memoryManager.injectShellcode).toHaveBeenCalledWith(1234, '9090', 'hex', {
      confirmed: true,
      payloadHash: 'abc123',
      validationMode: 'permissive',
    });
  });
});
