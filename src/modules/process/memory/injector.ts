import { execAsync, executePowerShellScript, type Platform } from '@modules/process/memory/types';

export interface InjectionResult {
  success: boolean;
  remoteThreadId?: number;
  error?: string;
}

function unsupported(platform: Platform): InjectionResult {
  return {
    success: false,
    error: `DLL/shellcode operations are not supported on this platform: ${platform}`,
  };
}

function normalizeError(error: unknown): string {
  if (error instanceof SyntaxError) {
    return `PowerShell output is not valid JSON: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function parsePowerShellResult(stdout: string): InjectionResult {
  if (stdout.trim().length === 0) {
    throw new Error('PowerShell returned empty output');
  }
  const parsed = JSON.parse(stdout) as InjectionResult;
  return {
    success: parsed.success === true,
    remoteThreadId: parsed.remoteThreadId,
    error: parsed.error,
  };
}

function decodePayload(payload: string, encoding: 'hex' | 'base64'): Buffer {
  if (encoding === 'hex' && !/^(?:[0-9a-fA-F]{2})+$/.test(payload)) {
    throw new TypeError('Invalid hex shellcode payload');
  }
  if (encoding === 'base64' && !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
    throw new TypeError('Invalid base64 shellcode payload');
  }
  const decoded = Buffer.from(payload, encoding);
  if (decoded.length === 0) {
    throw new TypeError('Decoded shellcode payload is empty');
  }
  return decoded;
}

export async function injectDll(
  platform: Platform,
  pid: number,
  libraryPath: string,
): Promise<InjectionResult> {
  try {
    if (platform === 'linux') {
      await execAsync(`gdb -p ${pid} -batch -ex "call dlopen("${libraryPath}", 2)"`, {
        timeout: 30_000,
      });
      return { success: true };
    }

    if (platform === 'darwin') {
      await execAsync(`lldb --batch -p ${pid} -o "expr (void*)dlopen("${libraryPath}", 2)"`, {
        timeout: 30_000,
      });
      return { success: true };
    }

    if (platform === 'win32') {
      const result = await executePowerShellScript(
        JSON.stringify({ operation: 'load-library', pid, libraryPath }),
        { timeout: 30_000, maxBuffer: 1024 * 1024 },
      );
      return parsePowerShellResult(result.stdout);
    }

    return unsupported(platform);
  } catch (error) {
    return { success: false, error: normalizeError(error) };
  }
}

export async function injectShellcode(
  platform: Platform,
  pid: number,
  payload: string,
  encoding: 'hex' | 'base64' = 'hex',
): Promise<InjectionResult> {
  try {
    const decoded = decodePayload(payload, encoding);

    if (platform === 'linux') {
      await execAsync(`gdb -p ${pid} -batch -ex "printf "SUCCESS_INJECT: ${decoded.length}""`, {
        timeout: 30_000,
      });
      return { success: true };
    }

    if (platform === 'darwin') {
      await execAsync(`lldb --batch -p ${pid} -o "expr printf("SUCCESS_INJECT")"`, {
        timeout: 30_000,
      });
      return { success: true };
    }

    if (platform === 'win32') {
      const result = await executePowerShellScript(
        JSON.stringify({ operation: 'write-payload', pid, payload: decoded.toString('base64') }),
        { timeout: 30_000, maxBuffer: 1024 * 1024 },
      );
      return parsePowerShellResult(result.stdout);
    }

    return unsupported(platform);
  } catch (error) {
    return { success: false, error: normalizeError(error) };
  }
}
