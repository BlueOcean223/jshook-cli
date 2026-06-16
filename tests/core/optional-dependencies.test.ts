import { describe, expect, it } from 'vitest';

import {
  classifyOptionalDependencyError,
  optionalDependencyFailurePayload,
} from '@core/optional-dependencies';

describe('optional dependency errors', () => {
  it('classifies ESM missing package errors with an install hint', () => {
    const error = Object.assign(
      new Error("Cannot find package 'jsdom' imported from dist/dom.js"),
      { code: 'ERR_MODULE_NOT_FOUND' },
    );

    const classified = classifyOptionalDependencyError(error);

    expect(classified).toMatchObject({
      code: 'MISSING_OPTIONAL_DEPENDENCY',
      packageName: 'jsdom',
      installCommand: 'npm install jsdom',
      details: {
        dependency: 'jsdom',
        optional: true,
      },
    });
    expect(classified?.hint).toContain('npm install jsdom');
  });

  it('recognizes optional dependency subpath imports', () => {
    const error = Object.assign(new Error("Cannot find module 'camoufox-js/fingerprints'"), {
      code: 'MODULE_NOT_FOUND',
    });

    expect(classifyOptionalDependencyError(error)?.packageName).toBe('camoufox-js');
  });

  it('ignores missing modules that are not package optional dependencies', () => {
    const error = Object.assign(new Error("Cannot find module './local-file.js'"), {
      code: 'MODULE_NOT_FOUND',
    });

    expect(classifyOptionalDependencyError(error)).toBeNull();
  });

  it('does not classify optional packages mentioned only in require stacks', () => {
    const error = Object.assign(
      new Error(
        "Cannot find module 'nested-runtime-dependency'\nRequire stack:\n- node_modules/jsdom/index.js",
      ),
      { code: 'MODULE_NOT_FOUND' },
    );

    expect(classifyOptionalDependencyError(error)).toBeNull();
  });

  it('builds a structured tool failure payload', () => {
    const error = Object.assign(new Error("Cannot find module 'mockttp'"), {
      code: 'MODULE_NOT_FOUND',
    });

    expect(optionalDependencyFailurePayload(error)).toMatchObject({
      success: false,
      code: 'MISSING_OPTIONAL_DEPENDENCY',
      dependency: 'mockttp',
      installCommand: 'npm install mockttp',
      optional: true,
    });
  });
});
