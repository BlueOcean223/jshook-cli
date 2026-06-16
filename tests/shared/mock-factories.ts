import { vi, type Mock } from 'vitest';
import { TEST_URLS } from '@tests/shared/test-urls';

export type DeepPartial<T> = T extends object
  ? {
      [P in keyof T]?: DeepPartial<T[P]>;
    }
  : T;

export interface PuppeteerPageMirror {
  url: Mock<() => string>;
  title: Mock<() => Promise<string>>;
  $: Mock<(selector: string) => Promise<unknown>>;
  $$: Mock<(selector: string) => Promise<unknown[]>>;
  evaluate: Mock<(fn: unknown, ...args: unknown[]) => Promise<unknown>>;
  goto: Mock<(url: string, options?: unknown) => Promise<unknown>>;
  waitForSelector: Mock<(selector: string, options?: unknown) => Promise<unknown>>;
  waitForNavigation: Mock<(options?: unknown) => Promise<unknown>>;
  setUserAgent: Mock<(userAgent: string) => Promise<void>>;
  evaluateOnNewDocument: Mock<(fn: unknown, ...args: unknown[]) => Promise<void>>;
}

export function createPageMock(
  overrides: DeepPartial<PuppeteerPageMirror> = {},
): PuppeteerPageMirror {
  return {
    url: vi.fn(() => TEST_URLS.root),
    title: vi.fn(async () => 'Default Title'),
    $: vi.fn(async () => null),
    $$: vi.fn(async () => []),
    evaluate: vi.fn(async () => ({})),
    goto: vi.fn(async () => null),
    waitForSelector: vi.fn(async () => null),
    waitForNavigation: vi.fn(async () => null),
    setUserAgent: vi.fn(async () => {}),
    evaluateOnNewDocument: vi.fn(async () => {}),
    ...overrides,
  } as unknown as PuppeteerPageMirror;
}
