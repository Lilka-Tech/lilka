/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  mutate: ['src/**/*.{ts,tsx}', '!src/client/lilka/trpc/**'],
  ignorePatterns: ['/output', '/dist', '/dist-*', '/test-results', '/.playwright-cli', '/.fallow', '/.18d0f9*.bun-build'],
  testRunner: 'command',
  commandRunner: {
    command: 'bun --config=src/infrastructure/repo/bunfig.toml test --concurrency=1 test/unit test/integration',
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
