import { expect, test } from 'bun:test';
import { assertQualityBaseline, qualitySnapshot } from '../../../src/infrastructure/repo/scripts/ci/quality-ratchet.mjs';

const baseline = {
  scores: { react: 90, nest: 94, fallow: 65 },
  diagnostics: ['known', 'known'],
};
test('quality rejects new violations even with unchanged score', () =>
  expect(() => assertQualityBaseline({ ...baseline, diagnostics: ['known', 'new'] }, baseline)).toThrow());
test('quality rejects worse score even without new violations', () =>
  expect(() => assertQualityBaseline({ ...baseline, scores: { ...baseline.scores, nest: 93 } }, baseline)).toThrow());
test('quality preserves duplicate diagnostic counts', () =>
  expect(() => assertQualityBaseline({ ...baseline, diagnostics: ['known', 'known', 'known'] }, baseline)).toThrow());
test('quality accepts resolved diagnostics', () => expect(() => assertQualityBaseline({ ...baseline, diagnostics: [] }, baseline)).not.toThrow());
test('invalid analyzer JSON cannot pass', () => expect(() => qualitySnapshot({ summary: {} }, {}, {})).toThrow());

test('quality accepts reduced complexity severity for the same function', () => {
  const prior = {
    ...baseline,
    diagnostics: ['src/view.ts|render|high|cognitive_crap'],
  };
  expect(() => assertQualityBaseline({ ...prior, diagnostics: ['src/view.ts|render|moderate|cognitive_crap'] }, prior)).not.toThrow();
});

test('quality accepts resolved complexity dimensions for the same function', () => {
  const prior = {
    ...baseline,
    diagnostics: ['src/view.ts|render|critical|all'],
  };
  expect(() => assertQualityBaseline({ ...prior, diagnostics: ['src/view.ts|render|high|both'] }, prior)).not.toThrow();
  expect(() =>
    assertQualityBaseline(
      {
        ...prior,
        diagnostics: ['src/view.ts|render|critical|cyclomatic_crap'],
      },
      prior,
    ),
  ).not.toThrow();
});

test('quality still rejects more severe complexity and newly exceeded dimensions', () => {
  const prior = {
    ...baseline,
    diagnostics: ['src/view.ts|render|moderate|cognitive'],
  };
  expect(() => assertQualityBaseline({ ...prior, diagnostics: ['src/view.ts|render|high|cognitive'] }, prior)).toThrow('New quality violations');
  expect(() => assertQualityBaseline({ ...prior, diagnostics: ['src/view.ts|render|moderate|both'] }, prior)).toThrow('New quality violations');
  const cognitiveCrap = {
    ...baseline,
    diagnostics: ['src/view.ts|render|moderate|cognitive_crap'],
  };
  expect(() =>
    assertQualityBaseline(
      {
        ...cognitiveCrap,
        diagnostics: ['src/view.ts|render|moderate|cyclomatic_crap'],
      },
      cognitiveCrap,
    ),
  ).toThrow('New quality violations');
});

test('complexity improvements cannot hide an additional function or duplicate', () => {
  const prior = {
    ...baseline,
    diagnostics: ['src/view.ts|render|critical|all'],
  };
  expect(() => assertQualityBaseline({ ...prior, diagnostics: ['src/view.ts|other|moderate|cognitive'] }, prior)).toThrow('New quality violations');
  expect(() =>
    assertQualityBaseline(
      {
        ...prior,
        diagnostics: ['src/view.ts|render|moderate|cognitive', 'src/view.ts|render|moderate|cognitive'],
      },
      prior,
    ),
  ).toThrow('New quality violations');
});
