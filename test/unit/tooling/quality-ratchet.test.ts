import { expect, test } from 'bun:test';
import { assertQualityBaseline, qualitySnapshot } from '../../../scripts/ci/quality-ratchet.mjs';

const baseline = { scores: { react: 90, nest: 94, fallow: 65 }, diagnostics: ['known', 'known'] };
test('quality rejects new violations even with unchanged score', () =>
  expect(() => assertQualityBaseline({ ...baseline, diagnostics: ['known', 'new'] }, baseline)).toThrow());
test('quality rejects worse score even without new violations', () =>
  expect(() => assertQualityBaseline({ ...baseline, scores: { ...baseline.scores, nest: 93 } }, baseline)).toThrow());
test('quality preserves duplicate diagnostic counts', () =>
  expect(() => assertQualityBaseline({ ...baseline, diagnostics: ['known', 'known', 'known'] }, baseline)).toThrow());
test('quality accepts resolved diagnostics', () => expect(() => assertQualityBaseline({ ...baseline, diagnostics: [] }, baseline)).not.toThrow());
test('invalid analyzer JSON cannot pass', () => expect(() => qualitySnapshot({ summary: {} }, {}, {})).toThrow());
