import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const processState = vi.hoisted(() => ({
  platform: 'linux',
  processInfo: { pid: 1, name: 'node', executablePath: '/usr/bin/node' } as {
    pid: number;
    name: string;
    executablePath?: string;
  } | null,
}));

vi.mock('@modules/process', () => ({
  UnifiedProcessManager: class {
    getPlatform() {
      return processState.platform;
    }

    getProcessByPid() {
      return Promise.resolve(processState.processInfo);
    }
  },
}));

import {
  InjectionValidationMode,
  InjectionValidator,
  normalizeInjectionValidationMode,
} from '@modules/process/memory/injection-validator';

describe('InjectionValidator', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    processState.platform = 'linux';
    processState.processInfo = { pid: 1, name: 'node', executablePath: '/usr/bin/node' };
  });

  function createValidator(mode: InjectionValidationMode, requireHashForDll = false) {
    return new InjectionValidator({
      mode,
      maxShellcodeSize: 8,
      requireHashForDll,
    });
  }

  function createTempPayload(contents: string) {
    const dir = mkdtempSync(join(tmpdir(), 'jshook-injection-'));
    tempDirs.push(dir);
    const filePath = join(dir, 'payload.dll');
    writeFileSync(filePath, contents);
    return filePath;
  }

  it('rejects missing DLL payloads before injection', async () => {
    const validator = createValidator(InjectionValidationMode.BALANCED);

    const result = await validator.validateDllPayload('/missing/payload.dll');

    expect(result).toMatchObject({
      valid: false,
      fileExists: false,
      errors: ['DLL file not found: /missing/payload.dll'],
    });
  });

  it('requires payloadHash for DLLs in strict mode', async () => {
    const validator = createValidator(InjectionValidationMode.STRICT, true);
    const payloadPath = createTempPayload('dll bytes');

    const result = await validator.validateDllPayload(payloadPath);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('DLL hash validation required but no payloadHash provided');
  });

  it('rejects invalid shellcode encoding', async () => {
    const validator = createValidator(InjectionValidationMode.BALANCED);

    const result = await validator.validateShellcodePayload('xyz', 'hex');

    expect(result).toMatchObject({
      valid: false,
      encodingValid: false,
    });
    expect(result.errors.join('\n')).toContain('Invalid hex encoding');
  });

  it('rejects critical system processes', async () => {
    processState.platform = 'linux';
    processState.processInfo = { pid: 1, name: 'systemd', executablePath: '/sbin/systemd' };
    const validator = createValidator(InjectionValidationMode.BALANCED);

    const result = await validator.validateTargetProcess(1);

    expect(result).toMatchObject({
      valid: false,
      isCriticalSystemProcess: true,
    });
    expect(result.errors.join('\n')).toContain('critical system process');
  });

  it('normalizes invalid validation modes to balanced', () => {
    expect(normalizeInjectionValidationMode('invalid' as never)).toBe(
      InjectionValidationMode.BALANCED,
    );
  });
});
