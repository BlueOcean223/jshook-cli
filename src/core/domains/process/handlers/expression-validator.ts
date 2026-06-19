import * as parser from '@babel/parser';
import traverse from '@babel/traverse';

const MAX_EXPRESSION_LENGTH = 50_000;

const BLOCKED_IDENTIFIERS = new Set([
  'eval',
  'Function',
  'require',
  'process',
  '__dirname',
  '__filename',
  'global',
  'import',
  'constructor',
  '__proto__',
]);

const BLOCKED_GLOBALS = new Set(['AsyncFunction', 'GeneratorFunction', 'AsyncGeneratorFunction']);

const BLOCKED_MEMBER_PATTERNS = [
  { object: 'window', property: 'constructor' },
  { object: 'Object', property: 'constructor' },
  { object: 'Array', property: 'constructor' },
  { object: 'String', property: 'constructor' },
];

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateExpression(expression: string): ValidationResult {
  if (!expression || expression.trim().length === 0) {
    return {
      valid: false,
      error: 'Empty expression not allowed',
    };
  }

  if (expression.length > MAX_EXPRESSION_LENGTH) {
    return {
      valid: false,
      error: `Expression too long (max ${MAX_EXPRESSION_LENGTH} chars)`,
    };
  }

  try {
    const ast = parser.parse(`(${expression});`, {
      sourceType: 'script',
      errorRecovery: false,
    });

    let violation: string | null = null;

    traverse(ast, {
      Identifier(path) {
        const name = path.node.name;
        if (BLOCKED_IDENTIFIERS.has(name)) {
          const parent = path.parent;
          const isMemberProperty =
            parent.type === 'MemberExpression' && parent.property === path.node;
          const isObjectKey = parent.type === 'ObjectProperty' && parent.key === path.node;

          if (!isMemberProperty && !isObjectKey) {
            violation = `Access to '${name}' is blocked for security reasons`;
            path.stop();
            return;
          }
        }

        if (BLOCKED_GLOBALS.has(name)) {
          violation = `Access to '${name}' is blocked for security reasons`;
          path.stop();
        }
      },

      MemberExpression(path) {
        const obj = path.node.object;
        const prop = path.node.property;
        const propertyName =
          prop.type === 'Identifier'
            ? prop.name
            : prop.type === 'StringLiteral'
              ? prop.value
              : undefined;

        if (obj.type === 'Identifier' && propertyName) {
          for (const pattern of BLOCKED_MEMBER_PATTERNS) {
            if (obj.name === pattern.object && propertyName === pattern.property) {
              violation = `Access to '${pattern.object}.${pattern.property}' is blocked for security reasons`;
              path.stop();
              return;
            }
          }
        }

        if (propertyName === 'constructor') {
          violation = `Access to 'constructor' property is blocked for security reasons`;
          path.stop();
          return;
        }

        if (propertyName === '__proto__') {
          violation = `Access to '__proto__' is blocked for security reasons`;
          path.stop();
        }
      },

      Import(path) {
        violation = 'Dynamic import() is blocked for security reasons';
        path.stop();
      },

      NewExpression(path) {
        const callee = path.node.callee;
        if (callee.type === 'Identifier' && BLOCKED_IDENTIFIERS.has(callee.name)) {
          violation = `Instantiation of '${callee.name}' is blocked for security reasons`;
          path.stop();
        }
      },

      CallExpression(path) {
        const callee = path.node.callee;
        if (callee.type === 'Identifier' && callee.name === 'eval') {
          violation = "Call to 'eval' is blocked for security reasons";
          path.stop();
        }
      },
    });

    if (violation) {
      return {
        valid: false,
        error: violation,
      };
    }

    return { valid: true };
  } catch (parseError) {
    return {
      valid: false,
      error: `Expression parsing failed: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
    };
  }
}

export function sanitizeErrorMessage(error: string): string {
  return error
    .replace(/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n]*/g, '[PATH]')
    .replace(/\/(?:home|Users)\/[^\s]+/g, '[PATH]')
    .replace(/\/(?:[^/\s]+\/)+[^/\s]+/g, '[PATH]')
    .replace(/\b(?:Administrator|admin|root|user)\b/gi, '[USER]');
}
