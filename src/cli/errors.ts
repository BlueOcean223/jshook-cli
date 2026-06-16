import { classifyOptionalDependencyError } from '@core/optional-dependencies';

export type CliErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'MISSING_OPTIONAL_DEPENDENCY'
  | 'ACTIVATION_FAILED'
  | 'INVOKE_FAILED'
  | 'INTERNAL';

export class CliError extends Error {
  readonly code: CliErrorCode;
  readonly details?: unknown;
  readonly hint?: string;

  constructor(
    code: CliErrorCode,
    message: string,
    options: { details?: unknown; hint?: string } = {},
  ) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.details = options.details;
    this.hint = options.hint;
  }
}

function isCliErrorCode(value: unknown): value is CliErrorCode {
  return (
    value === 'VALIDATION' ||
    value === 'NOT_FOUND' ||
    value === 'MISSING_OPTIONAL_DEPENDENCY' ||
    value === 'ACTIVATION_FAILED' ||
    value === 'INVOKE_FAILED' ||
    value === 'INTERNAL'
  );
}

export function toCliError(error: unknown, fallbackCode: CliErrorCode = 'INTERNAL'): CliError {
  if (error instanceof CliError) return error;
  if (error && typeof error === 'object') {
    const record = error as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    if (isCliErrorCode(record.code) && typeof record.message === 'string') {
      return new CliError(record.code, record.message, {
        details: record.details,
        hint: typeof record.hint === 'string' ? record.hint : undefined,
      });
    }
  }
  const missingOptionalDependency = classifyOptionalDependencyError(error);
  if (missingOptionalDependency) {
    return new CliError('MISSING_OPTIONAL_DEPENDENCY', missingOptionalDependency.message, {
      details: missingOptionalDependency.details,
      hint: missingOptionalDependency.hint,
    });
  }
  if (error instanceof Error) {
    const message = error.message || 'Unexpected error';
    const code = /not found|unknown tool/i.test(message)
      ? 'NOT_FOUND'
      : /invalid|missing|required|json|parse/i.test(message)
        ? 'VALIDATION'
        : fallbackCode;
    return new CliError(code, message, { details: error.stack });
  }
  return new CliError(fallbackCode, String(error));
}
