const { spawnSync } = require('node:child_process');
const path = require('node:path');

// Native module ABI compatibility check. When switching Node versions, native
// modules may have been compiled against a different NODE_MODULE_VERSION.
// Detect this locally and try a best-effort rebuild without blocking install.

const NATIVE_MODULES = ['better-sqlite3', 'isolated-vm', 'koffi'];

function checkNativeModuleAbi() {
  const isCiEnv = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  if (isCiEnv) return;

  const needsRebuild = [];
  for (const mod of NATIVE_MODULES) {
    try {
      require(mod);
    } catch (err) {
      const msg = err && err.message ? err.message : '';
      if (
        msg.includes('NODE_MODULE_VERSION') ||
        msg.includes('ERR_DLOPEN_FAILED') ||
        msg.includes('was compiled against a different') ||
        msg.includes('Could not locate the bindings file')
      ) {
        needsRebuild.push(mod);
      }
    }
  }

  if (needsRebuild.length === 0) return;

  console.log(
    `[postinstall] Native module ABI mismatch detected for: ${needsRebuild.join(', ')}`,
  );

  for (const mod of needsRebuild) {
    const result = spawnSync('npm', ['rebuild', mod, '--foreground-scripts'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: process.cwd(),
      shell: true,
      timeout: 120_000,
    });

    if (result.status === 0) {
      console.log(`[postinstall] ✓ Rebuilt ${mod} successfully`);
    } else {
      console.warn(
        `[postinstall] ✗ Failed to rebuild ${mod}. Run manually: npm rebuild ${mod} --foreground-scripts`,
      );
      try {
        const pkgDir = path.dirname(require.resolve(`${mod}/package.json`));
        console.warn(`[postinstall] Module directory: ${pkgDir}`);
      } catch {
        // ignore
      }
    }
  }
}

try {
  checkNativeModuleAbi();
} catch (err) {
  console.warn(`[postinstall] ABI check failed (non-fatal): ${err && err.message ? err.message : err}`);
}
