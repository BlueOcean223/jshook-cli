import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';

import { logger } from '@utils/logger';

export enum InjectionValidationMode {
  STRICT = 'strict',
  BALANCED = 'balanced',
  PERMISSIVE = 'permissive',
  DISABLED = 'disabled',
}

export type InjectionValidationModeValue =
  | InjectionValidationMode
  | 'strict'
  | 'balanced'
  | 'permissive'
  | 'disabled';

export interface InjectionOptions {
  confirmed?: boolean;
  payloadHash?: string;
  validationMode?: InjectionValidationModeValue;
}

export interface InjectionValidatorConfig {
  mode: InjectionValidationMode;
  maxShellcodeSize: number;
  requireHashForDll: boolean;
}

export interface TargetProcessValidation {
  valid: boolean;
  processExists: boolean;
  processAccessible: boolean;
  isCriticalSystemProcess: boolean;
  processName?: string;
  executablePath?: string;
  isSigned?: boolean;
  signatureValid?: boolean;
  warnings: string[];
  errors: string[];
}

export interface PayloadValidation {
  valid: boolean;
  payloadType: 'dll' | 'shellcode';
  fileExists?: boolean;
  fileSize?: number;
  expectedHash?: string;
  actualHash?: string;
  hashMatch?: boolean;
  shellcodeSize?: number;
  encodingValid?: boolean;
  warnings: string[];
  errors: string[];
}

export interface ConfirmationRequirement {
  required: boolean;
  reason?: string;
  overrideFlag?: string;
}

const CRITICAL_SYSTEM_PROCESSES: Record<string, string[]> = {
  win32: [
    'csrss.exe',
    'smss.exe',
    'winlogon.exe',
    'services.exe',
    'lsass.exe',
    'wininit.exe',
    'System',
  ],
  linux: ['init', 'systemd', 'kthreadd'],
  darwin: ['launchd', 'kernel_task'],
};

const MAX_REASONABLE_DLL_SIZE = 50 * 1024 * 1024;
const MIN_REASONABLE_SHELLCODE_SIZE = 4;

export class InjectionValidator {
  constructor(private readonly config: InjectionValidatorConfig) {}

  async validateTargetProcess(pid: number): Promise<TargetProcessValidation> {
    const result: TargetProcessValidation = {
      valid: true,
      processExists: false,
      processAccessible: false,
      isCriticalSystemProcess: false,
      warnings: [],
      errors: [],
    };

    if (this.config.mode === InjectionValidationMode.DISABLED) {
      result.processExists = true;
      result.processAccessible = true;
      return result;
    }

    if (!Number.isInteger(pid) || pid <= 0) {
      result.valid = false;
      result.errors.push(`Invalid PID: ${pid}`);
      return result;
    }

    try {
      const { UnifiedProcessManager } = await import('@modules/process');
      const processManager = new UnifiedProcessManager();
      const processInfo = await processManager.getProcessByPid(pid);

      if (!processInfo) {
        result.valid = false;
        result.errors.push(`Process ${pid} does not exist or is not accessible`);
        return result;
      }

      result.processExists = true;
      result.processAccessible = true;
      result.processName = processInfo.name;
      result.executablePath = processInfo.executablePath ?? '';

      const platform = processManager.getPlatform();
      const criticalProcesses = CRITICAL_SYSTEM_PROCESSES[platform] ?? [];
      const processNameLower = processInfo.name.toLowerCase();

      if (criticalProcesses.some((critical) => processNameLower.includes(critical.toLowerCase()))) {
        result.valid = false;
        result.isCriticalSystemProcess = true;
        result.errors.push(`Target process is a critical system process: ${processInfo.name}`);
        return result;
      }

      if (platform === 'win32' && this.config.mode !== InjectionValidationMode.PERMISSIVE) {
        const signatureCheck = await this.checkWindowsSignature(processInfo.executablePath ?? '');
        result.isSigned = signatureCheck.isSigned;
        result.signatureValid = signatureCheck.isValid;

        if (!signatureCheck.isSigned && this.config.mode === InjectionValidationMode.BALANCED) {
          result.warnings.push(`Process is not digitally signed: ${processInfo.name}`);
        }
      }
    } catch (error) {
      result.valid = false;
      result.errors.push(
        `Failed to validate process: ${error instanceof Error ? error.message : String(error)}`,
      );
      logger.debug('Process validation error:', error);
    }

    return result;
  }

  async validateDllPayload(
    dllPath: string,
    options?: { expectedHash?: string },
  ): Promise<PayloadValidation> {
    const result: PayloadValidation = {
      valid: true,
      payloadType: 'dll',
      warnings: [],
      errors: [],
    };

    if (this.config.mode === InjectionValidationMode.DISABLED) {
      return result;
    }

    try {
      result.fileExists = existsSync(dllPath);
      if (!result.fileExists) {
        result.valid = false;
        result.errors.push(`DLL file not found: ${dllPath}`);
        return result;
      }

      const stats = statSync(dllPath);
      result.fileSize = stats.size;

      if (result.fileSize > MAX_REASONABLE_DLL_SIZE) {
        result.warnings.push(
          `DLL file is unusually large (${Math.round(result.fileSize / 1024 / 1024)}MB). Verify this is correct.`,
        );
      }

      if (this.config.requireHashForDll && !options?.expectedHash) {
        result.valid = false;
        result.errors.push('DLL hash validation required but no payloadHash provided');
      }

      if (options?.expectedHash) {
        result.expectedHash = options.expectedHash;
        result.actualHash = this.computeBufferHash(readFileSync(dllPath));
        result.hashMatch = result.actualHash === options.expectedHash;

        if (!result.hashMatch) {
          result.valid = false;
          result.errors.push('DLL hash mismatch');
        }
      }
    } catch (error) {
      result.valid = false;
      result.errors.push(
        `Failed to validate DLL: ${error instanceof Error ? error.message : String(error)}`,
      );
      logger.debug('DLL validation error:', error);
    }

    return result;
  }

  async validateShellcodePayload(
    shellcode: string,
    encoding: 'hex' | 'base64',
    options?: { expectedHash?: string },
  ): Promise<PayloadValidation> {
    const result: PayloadValidation = {
      valid: true,
      payloadType: 'shellcode',
      encodingValid: false,
      warnings: [],
      errors: [],
    };

    if (this.config.mode === InjectionValidationMode.DISABLED) {
      result.encodingValid = true;
      return result;
    }

    if (!shellcode || shellcode.length === 0) {
      result.valid = false;
      result.errors.push('Shellcode is empty');
      return result;
    }

    try {
      const shellcodeBytes = decodeShellcode(shellcode, encoding);
      result.encodingValid = true;
      result.shellcodeSize = shellcodeBytes.length;

      if (result.shellcodeSize > this.config.maxShellcodeSize) {
        result.valid = false;
        result.errors.push(
          `Shellcode size (${result.shellcodeSize} bytes) exceeds maximum allowed (${this.config.maxShellcodeSize} bytes)`,
        );
      }

      if (result.shellcodeSize < MIN_REASONABLE_SHELLCODE_SIZE) {
        result.warnings.push(
          `Shellcode is suspiciously small (${result.shellcodeSize} bytes). Verify this is correct.`,
        );
      }

      if (options?.expectedHash) {
        result.expectedHash = options.expectedHash;
        result.actualHash = this.computeBufferHash(shellcodeBytes);
        result.hashMatch = result.actualHash === options.expectedHash;

        if (!result.hashMatch) {
          result.valid = false;
          result.errors.push('Shellcode hash mismatch');
        }
      }
    } catch (error) {
      result.valid = false;
      result.errors.push(
        `Failed to validate shellcode: ${error instanceof Error ? error.message : String(error)}`,
      );
      logger.debug('Shellcode validation error:', error);
    }

    return result;
  }

  requireConfirmation(
    targetValidation: TargetProcessValidation,
    payloadValidation: PayloadValidation,
  ): ConfirmationRequirement {
    const result: ConfirmationRequirement = {
      required: false,
      overrideFlag: 'confirmed',
    };

    if (
      this.config.mode === InjectionValidationMode.DISABLED ||
      this.config.mode === InjectionValidationMode.PERMISSIVE ||
      this.config.mode === InjectionValidationMode.BALANCED
    ) {
      return result;
    }

    const reasons: string[] = [];
    if (targetValidation.isSigned === false) {
      reasons.push('target process is not digitally signed');
    }
    if (targetValidation.warnings.length > 0) {
      reasons.push('target process has validation warnings');
    }
    if (payloadValidation.warnings.length > 0) {
      reasons.push('payload has validation warnings');
    }

    if (reasons.length > 0) {
      result.required = true;
      result.reason = `Confirmation required: ${reasons.join(', ')}`;
    }

    return result;
  }

  private computeBufferHash(buffer: Buffer): string {
    return createHash('sha256').update(buffer).digest('hex');
  }

  private async checkWindowsSignature(
    _executablePath?: string,
  ): Promise<{ isSigned: boolean; isValid: boolean }> {
    return { isSigned: false, isValid: false };
  }
}

function decodeShellcode(shellcode: string, encoding: 'hex' | 'base64'): Buffer {
  if (encoding === 'hex') {
    const cleanHex = shellcode.replace(/\s/g, '');
    if (!/^[0-9A-Fa-f]*$/.test(cleanHex) || cleanHex.length % 2 !== 0) {
      throw new Error('Invalid hex encoding in shellcode');
    }
    return Buffer.from(cleanHex, 'hex');
  }

  const cleanBase64 = shellcode.replace(/\s/g, '');
  const shellcodeBytes = Buffer.from(cleanBase64, 'base64');
  if (shellcodeBytes.length === 0 || shellcodeBytes.toString('base64') !== cleanBase64) {
    throw new Error('Invalid base64 encoding in shellcode');
  }
  return shellcodeBytes;
}

export function normalizeInjectionValidationMode(
  modeValue?: InjectionValidationModeValue,
): InjectionValidationMode {
  const modeStr = (modeValue ?? process.env.JSHOOK_INJECTION_VALIDATION_MODE ?? 'balanced')
    .toString()
    .toLowerCase();

  return Object.values(InjectionValidationMode).includes(modeStr as InjectionValidationMode)
    ? (modeStr as InjectionValidationMode)
    : InjectionValidationMode.BALANCED;
}

export function createValidatorFromEnv(
  modeOverride?: InjectionValidationModeValue,
): InjectionValidator {
  const mode = normalizeInjectionValidationMode(modeOverride);

  return new InjectionValidator({
    mode,
    maxShellcodeSize: 1024 * 1024,
    requireHashForDll: mode === InjectionValidationMode.STRICT,
  });
}
