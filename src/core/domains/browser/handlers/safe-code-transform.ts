/**
 * Safe code transformation for Camoufox page.evaluate().
 *
 * The transform avoids compiling user-provided code in the Node.js process.
 * User code is serialized into a transport wrapper that Camoufox/Playwright
 * sends to the browser context for parsing and execution.
 */

export interface CodeTransformOptions {
  /**
   * User-provided expression or statement block.
   */
  code: string;
}

export interface CodeTransformResult {
  /**
   * Function object passed to page.evaluate().
   */
  evaluateFunction: () => unknown;

  /**
   * Whether the code was wrapped.
   */
  wasWrapped: boolean;

  /**
   * Original code, retained for diagnostics.
   */
  originalCode: string;
}

export function transformCodeForCamoufox(options: CodeTransformOptions): CodeTransformResult {
  const { code } = options;
  const functionString = createBrowserEvalFunction(code);

  // The wrapper is fixed; user code only enters as a JSON string literal and is
  // evaluated after the wrapper is serialized into the browser context.
  const evaluateFunction = new Function(`return ${functionString}`)() as () => unknown;

  return {
    evaluateFunction,
    wasWrapped: true,
    originalCode: code,
  };
}

function createBrowserEvalFunction(code: string): string {
  const escapedCode = JSON.stringify(code);

  return `(function() {
    "use strict";
    return (0, eval)(${escapedCode});
  })`;
}

export function validateCodeSafety(code: string): { safe: boolean; reason?: string } {
  const dangerousPatterns = [
    /require\s*\(/,
    /process\s*\./,
    /process\s*\[/,
    /global\s*\./,
    /global\s*\[/,
    /child_process/,
    /fs\s*\./,
    /import\s*\(/,
    /__dirname/,
    /__filename/,
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(code)) {
      return {
        safe: false,
        reason: `Code contains potentially dangerous pattern: ${pattern.source}`,
      };
    }
  }

  return { safe: true };
}
