/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  mutate: [
    'src/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service.ts',
    'src/server/lilka/knowledge-labs/domain/services/knowledge-graph.service.ts',
    'src/server/lilka/knowledge-labs/domain/services/entity-extractor.service.ts',
  ],
  ignorePatterns: ['/output', '/dist', '/dist-*', '/test-results', '/.playwright-cli', '/.fallow', '/.18d0f9*.bun-build'],
  testRunner: 'command',
  commandRunner: {
    // Stryker requires a green initial dry-run. The full suite currently has unrelated red
    // tests on this branch (pre-existing WIP + environment-dependent ACP/native/X11 cases), so
    // mutation targets the knowledge-labs vector-search surface and runs only its (green) tests.
    // Override `mutate` on the CLI to broaden scope once the wider suite is green.
    command:
      'bun --config=src/infrastructure/repo/bunfig.toml test --concurrency=1 test/unit/server/lilka/modules/knowledge-labs test/unit/server/lilka/modules/database',
  },
  coverageAnalysis: 'off',
  disableTypeChecks: 'src/**/*.{ts,tsx}',
  concurrency: 4,
  timeoutMS: 120_000,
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
