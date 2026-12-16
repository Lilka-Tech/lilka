import { describe, expect, test } from 'bun:test';
import {
  expandBeamCombinations,
  SKIP_OPTION_ID,
  selectBeamOptions,
  selectSingleOption,
  type WireOptionEntry,
} from '@/server/lilka/exploration/domain/services/beam-selector';

const wireOptions: WireOptionEntry[] = [
  { wireId: 'o:0', option: { label: 'src/auth', value: 'src/auth' } },
  { wireId: 'o:1', option: { label: 'src/payments', value: 'src/payments' } },
  { wireId: 'o:2', option: { label: 'src/billing', value: 'src/billing' } },
  { wireId: 'o:3', option: { label: 'src/docs', value: 'src/docs' } },
];

describe('BeamSelector', () => {
  test('selects Top-K options meeting minProbability up to maxFanOut', () => {
    const selections = selectBeamOptions(
      {
        kind: 'choice',
        selectedId: 'o:1',
        confidence: 0.45,
        probabilities: { 'o:0': 0.25, 'o:1': 0.45, 'o:2': 0.2, 'o:3': 0.1 },
      },
      wireOptions,
      { maxFanOut: 3, minProbability: 0.18 },
      false,
    );

    expect(selections.map((s) => s.value)).toEqual(['src/payments', 'src/auth', 'src/billing']);
  });

  test('respects explicit __skip__ choice when allowed', () => {
    const single = selectSingleOption({ kind: 'choice', selectedId: SKIP_OPTION_ID, confidence: 0.9 }, wireOptions, true);
    expect(single?.skipped).toBe(true);
    expect(single?.value).toBeUndefined();

    const beam = selectBeamOptions({ kind: 'choice', selectedId: SKIP_OPTION_ID, confidence: 0.9 }, wireOptions, { maxFanOut: 3, minProbability: 0.1 }, true);
    expect(beam).toHaveLength(1);
    expect(beam[0]?.skipped).toBe(true);
  });

  test('expands Cartesian beam combinations ordered by joint probability', () => {
    const combos = expandBeamCombinations(
      [
        {
          name: 'dir',
          selections: [
            { wireId: 'o:1', value: 'src/payments', label: 'src/payments', probability: 0.6, skipped: false },
            { wireId: 'o:2', value: 'src/billing', label: 'src/billing', probability: 0.3, skipped: false },
          ],
        },
        {
          name: 'depth',
          selections: [
            { wireId: 'o:0', value: 2, label: '2', probability: 0.7, skipped: false },
            { wireId: 'o:1', value: 1, label: '1', probability: 0.3, skipped: false },
          ],
        },
      ],
      3,
    );

    expect(combos).toHaveLength(3);
    expect(combos[0]?.args).toEqual({ dir: 'src/payments', depth: 2 });
    expect(combos[1]?.args).toEqual({ dir: 'src/billing', depth: 2 });
    expect(combos[2]?.args).toEqual({ dir: 'src/payments', depth: 1 });
  });
});
