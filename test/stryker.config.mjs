/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  mutate: ['src/**/*.{ts,tsx}', '!src/client/lilka/trpc/**'],
  ignorePatterns: ['/output', '/dist', '/dist-*', '/test-results', '/.playwright-cli', '/.fallow', '/.18d0f9*.bun-build'],
  testRunner: 'command',
  commandRunner: {
    // Use the per-file bounded runner (each test file in its own process) instead of a single
    // `bun test` invocation: this suite requires process isolation (ACP/native/X11/subprocess
    // handles pollute a shared process). LILKA_SKIP_MUTATION=true prevents recursing into the
    // mutation stage that run-full-suite now appends.
    command: 'LILKA_SKIP_MUTATION=true bun test/scripts/run-full-suite.mjs',
  },
  coverageAnalysis: 'off',
  disableTypeChecks: 'src/**/*.{ts,tsx}',
  concurrency: 1,
  timeoutMS: 60_000,
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: {
    fileName: 'reports/mutation/mutation.html',
  },
  jsonReporter: {
    fileName: 'reports/mutation/mutation.json',
  },
  thresholds: {
    high: 80,
    low: 60,
    break: null,
  },
};
