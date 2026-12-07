import { describe, expect, test } from 'bun:test';
import { assertGate, assertPromotion } from '../../../src/infrastructure/repo/scripts/ci/gate.mjs';
import { classifyImpact } from '../../../src/infrastructure/repo/scripts/ci/impact.mjs';

describe('CI impact and delivery boundary', () => {
  test('documentation does not package products', () => expect(Object.values(classifyImpact(['docs/guide.md'])).some(Boolean)).toBe(false));
  test('marketplace assets do not trigger the application pipeline', () =>
    expect(Object.values(classifyImpact(['src/assets/marketplace/catalog/index.json'])).some(Boolean)).toBe(false));
  test('marketplace tooling selects quality only', () => {
    const result = classifyImpact(['src/infrastructure/repo/scripts/marketplace/validate.mjs']);
    expect(result.quality).toBe(true);
    expect(result.desktop).toBe(false);
    expect(result.api).toBe(false);
  });
  test('website changes select website and quality', () => {
    const result = classifyImpact(['src/client/website/main.tsx']);
    expect(result.website).toBe(true);
    expect(result.quality).toBe(true);
    expect(result.desktop).toBe(false);
  });
  test.each(['bun.lock', 'src/shared/schema.ts', 'unknown/file', 'src/server/shared/schema.ts'])('shared or unknown %s selects everything', (file) =>
    expect(Object.values(classifyImpact([file])).every(Boolean)).toBe(true));
  test('missing base selects full validation', () => expect(Object.values(classifyImpact([], true)).every(Boolean)).toBe(true));
  test.each(['failure', 'cancelled', 'skipped', undefined])('required job %s cannot pass gate', (result) => {
    const jobs = Object.fromEntries(
      ['coverage', 'media', 'quality', 'tests', 'native', 'cloud', 'website', 'desktop', 'ui', 'security', 'mutation'].map((k) => [k, { result: 'success' }]),
    );
    jobs.tests = { result };
    expect(() => assertGate(classifyImpact([], true), jobs)).toThrow();
  });
  test('unaffected jobs may skip', () => {
    const jobs = Object.fromEntries(
      ['coverage', 'media', 'quality', 'tests', 'native', 'cloud', 'website', 'desktop', 'ui', 'security', 'mutation'].map((k) => [k, { result: 'skipped' }]),
    );
    expect(() => assertGate(classifyImpact([]), jobs)).not.toThrow();
  });
  test('missing or malformed impact cannot silently waive validation', () => {
    expect(() => assertGate({}, {})).toThrow('impact');
    expect(() => assertGate({ ...classifyImpact([]), desktop: 'unknown' }, {})).toThrow('impact');
  });
  const current = { event: 'push', ref: 'refs/heads/main', sha: 'abc', latest: 'abc', gate: 'success' };
  test('current validated main can publish', () => expect(() => assertPromotion(current)).not.toThrow());
  test.each([
    { event: 'pull_request' },
    { ref: 'refs/heads/dev' },
    { latest: 'new' },
    { gate: 'failure' },
    { gate: 'skipped' },
  ])('rejects unsafe publication %j', (override) => expect(() => assertPromotion({ ...current, ...override })).toThrow());
});
