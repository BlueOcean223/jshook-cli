import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/cli.ts'],
  format: 'esm',
  clean: true,
  dts: false,
  minify: true,
  deps: {
    neverBundle: [
      'koffi',
      'better-sqlite3',
      'quickjs-emscripten',
      '@devicefarmer/adbkit',
      'camoufox-js',
      'playwright-core',
      'webcrack',
      'rebrowser-puppeteer-core',
      '@modelcontextprotocol/sdk',
      'jsdom',
      'mockttp',
      '@babel/generator',
      '@babel/parser',
      '@babel/traverse',
      '@babel/types',
      'fingerprint-generator',
      'fingerprint-injector',
    ],
  },
});
