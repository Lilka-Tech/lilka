import { changedFiles } from '../src/infrastructure/repo/scripts/ci/impact.mjs';
import { mutationTargets } from '../src/infrastructure/repo/scripts/ci/mutation-impact.mjs';

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  mutate: mutationTargets(changedFiles(process.env.CI_BASE_SHA)),
  ignorePatterns: ['/.lilka-tmp', '/.lilka', '/output', '/dist', '/dist-*', '/test-results', '/.playwright-cli', '/.fallow', '/.18d0f9*.bun-build'],
  testRunner: 'command',
  commandRunner: {
    // Exercise retrieval and persistence guards with their focused, green suites.
    command:
      'bun --config=src/infrastructure/repo/configs/bunfig.toml test --concurrency=1 test/unit/server/lilka/modules/knowledge-labs test/unit/server/lilka/modules/database test/unit/server/lilka/database',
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
    break: 61,
  },
};
