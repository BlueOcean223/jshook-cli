#!/usr/bin/env node
import { exec, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);
const dir = dirname(fileURLToPath(import.meta.url));
const root = resolve(dir, '..');
const keepTemp = process.argv.includes('--keep-temp');
const optionalPackages = [
  'jsdom',
  'koffi',
  'mockttp',
  'quickjs-emscripten',
  'rebrowser-puppeteer-core',
  'yauzl',
  join('@devicefarmer', 'adbkit'),
  join('@huggingface', 'transformers'),
  'better-sqlite3',
  'camoufox-js',
  'playwright-core',
  'webcrack',
];

function commandName(name) {
  return process.platform === 'win32' ? `${name}.cmd` : name;
}

function resolveCommandOnPath(name) {
  const names =
    process.platform === 'win32' ? [`${name}.cmd`, `${name}.exe`, `${name}.ps1`] : [name];
  const entries = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const entry of entries) {
    if (entry.toLowerCase().includes(`${sep}node_modules${sep}.bin`)) {
      continue;
    }
    for (const candidateName of names) {
      const candidate = join(entry, candidateName);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return commandName(name);
}

function quoteCmdArg(value) {
  return `"${String(value).replace(/(["^&|<>])/g, '^$1')}"`;
}

function shouldUseCmd(command) {
  return process.platform === 'win32' && /\.cmd$/i.test(command);
}

function currentPnpmCommand() {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && /pnpm/i.test(npmExecPath)) {
    return { command: process.execPath, args: [npmExecPath] };
  }
  return { command: resolveCommandOnPath('pnpm'), args: [] };
}

async function run(command, args, options = {}) {
  try {
    const execOptions = {
      cwd: root,
      maxBuffer: 20 * 1024 * 1024,
      ...options,
    };
    if (shouldUseCmd(command)) {
      return await execAsync(
        ['call', quoteCmdArg(command), ...args.map(quoteCmdArg)].join(' '),
        execOptions,
      );
    }
    return await execFileAsync(command, args, execOptions);
  } catch (error) {
    const stdout = error.stdout ? `\nstdout:\n${error.stdout}` : '';
    const stderr = error.stderr ? `\nstderr:\n${error.stderr}` : '';
    throw new Error(`${command} ${args.join(' ')} failed${stdout}${stderr}`);
  }
}

async function runJson(command, args, options = {}) {
  const { stdout } = await run(command, args, options);
  const trimmed = stdout.trim();
  const parsed = JSON.parse(trimmed);
  if (parsed.success !== true) {
    throw new Error(`${args.join(' ')} returned success=false:\n${trimmed}`);
  }
  return parsed;
}

function assertMissingOptionalDependency(envelope, dependency) {
  const result = envelope?.data?.result;
  if (
    result?.success !== false ||
    result?.code !== 'MISSING_OPTIONAL_DEPENDENCY' ||
    result?.dependency !== dependency ||
    typeof result?.hint !== 'string' ||
    !result.hint.includes(`npm install ${dependency}`)
  ) {
    throw new Error(
      `Expected structured missing optional dependency for ${dependency}:\n${JSON.stringify(
        envelope,
        null,
        2,
      )}`,
    );
  }
}

async function runDaemonSmoke(bin, installDir, stateDir) {
  let daemonStarted = false;
  try {
    const start = await runJson(bin, ['daemon', 'start', '--state-dir', stateDir, '--json'], {
      cwd: installDir,
    });
    daemonStarted = true;
    if (start?.data?.running !== true) {
      throw new Error(`Expected daemon start to report running=true:\n${JSON.stringify(start)}`);
    }

    const status = await runJson(bin, ['daemon', 'status', '--state-dir', stateDir, '--json'], {
      cwd: installDir,
    });
    if (status?.data?.running !== true) {
      throw new Error(`Expected daemon status to report running=true:\n${JSON.stringify(status)}`);
    }

    const closeMissing = await runJson(
      bin,
      ['daemon', 'session', 'close', 'pack-smoke-missing', '--state-dir', stateDir, '--json'],
      { cwd: installDir },
    );
    if (
      closeMissing?.data?.running !== true ||
      closeMissing?.data?.session !== 'pack-smoke-missing' ||
      closeMissing?.data?.closed !== false
    ) {
      throw new Error(
        `Expected daemon session close to be idempotent:\n${JSON.stringify(
          closeMissing,
          null,
          2,
        )}`,
      );
    }

    const stop = await runJson(bin, ['daemon', 'stop', '--state-dir', stateDir, '--json'], {
      cwd: installDir,
    });
    daemonStarted = false;
    if (stop?.data?.stopped !== true) {
      throw new Error(`Expected daemon stop to report stopped=true:\n${JSON.stringify(stop)}`);
    }
  } finally {
    if (daemonStarted) {
      await run(bin, ['daemon', 'stop', '--state-dir', stateDir, '--json'], {
        cwd: installDir,
      }).catch(() => undefined);
    }
  }
}

async function main() {
  const distCli = resolve(root, 'dist', 'cli.mjs');
  if (!existsSync(distCli)) {
    throw new Error('dist/cli.mjs is missing. Run `corepack pnpm run build` first.');
  }

  const smokeRoot = await mkdtemp(join(tmpdir(), 'jshook-pack-smoke-'));
  const packDir = join(smokeRoot, 'pack');
  const installDir = join(smokeRoot, 'install');
  await mkdir(packDir, { recursive: true });
  await mkdir(installDir, { recursive: true });

  try {
    const pnpm = currentPnpmCommand();
    await run(pnpm.command, [...pnpm.args, 'pack', '--pack-destination', packDir]);
    const tarballName = (await readdir(packDir)).find((name) => name.endsWith('.tgz'));
    if (!tarballName) {
      throw new Error('pnpm pack did not produce a .tgz file');
    }

    const tarballPath = join(packDir, tarballName);
    await writeFile(
      join(installDir, 'package.json'),
      JSON.stringify({ private: true, name: 'jshook-pack-smoke' }, null, 2),
    );

    await run(
      resolveCommandOnPath('npm'),
      ['install', '--omit=optional', '--no-audit', '--no-fund', tarballPath],
      {
        cwd: installDir,
      },
    );

    const installedOptional = optionalPackages.filter((name) =>
      existsSync(join(installDir, 'node_modules', name)),
    );
    if (installedOptional.length > 0) {
      throw new Error(
        `Optional packages were installed despite --omit=optional: ${installedOptional.join(', ')}`,
      );
    }

    const bin = join(
      installDir,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'jshook-cli.cmd' : 'jshook-cli',
    );
    const readme = join(installDir, 'node_modules', 'jshook-cli', 'README.md');
    const jsdomArgsFile = join(installDir, 'jsdom-args.json');
    const daemonStateDir = join(smokeRoot, 'daemon');
    await writeFile(jsdomArgsFile, JSON.stringify({ html: '<p>ok</p>' }));

    await run(bin, ['--version'], { cwd: installDir });
    await runJson(bin, ['tools', 'list', '--json'], { cwd: installDir });
    await runJson(bin, ['tools', 'search', 'javascript deobfuscation', '--top', '10', '--json'], {
      cwd: installDir,
    });
    await runJson(bin, ['tools', 'describe', 'detect_obfuscation', '--json'], { cwd: installDir });
    await runJson(bin, ['tools', 'route', 'javascript deobfuscation', '--json'], {
      cwd: installDir,
    });
    await runJson(bin, ['analyze', readme, '--json'], { cwd: installDir });
    assertMissingOptionalDependency(
      await runJson(
        bin,
        ['tools', 'call', 'browser_jsdom_parse', '--args-file', jsdomArgsFile, '--json'],
        { cwd: installDir },
      ),
      'jsdom',
    );
    await runDaemonSmoke(bin, installDir, daemonStateDir);

    console.log(
      `Pack smoke passed: ${basename(tarballPath)} installed with optional dependencies omitted.`,
    );
  } finally {
    if (keepTemp) {
      console.log(`Pack smoke temp kept: ${smokeRoot}`);
    } else {
      await rm(smokeRoot, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

await main();
