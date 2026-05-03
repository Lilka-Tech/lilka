import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

interface Agency {
  id: string;
  name: string;
  emoji: string | null;
}

function listSelectableAgencies(agencies: Agency[]): Agency[] {
  return agencies;
}

const agencyArb: fc.Arbitrary<Agency> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1, maxLength: 60 }),
  emoji: fc.oneof(fc.constant(null), fc.string({ minLength: 1, maxLength: 4 })),
});

const agencyListArb = fc.array(agencyArb, { minLength: 0, maxLength: 20 });

describe('Agency selector availability', () => {
  it('keeps every agency selectable', () => {
    fc.assert(
      fc.property(agencyListArb, (agencies) => {
        const result = listSelectableAgencies(agencies);
        expect(result).toHaveLength(agencies.length);
        expect(result.map((agency) => agency.id)).toEqual(agencies.map((agency) => agency.id));
      }),
      { numRuns: 100 },
    );
  });

  it('preserves name and emoji for every agency', () => {
    fc.assert(
      fc.property(agencyListArb, (agencies) => {
        const result = listSelectableAgencies(agencies);
        for (const [index, agency] of result.entries()) {
          expect(agency.name).toBe(agencies[index].name);
          expect(agency.emoji).toBe(agencies[index].emoji);
        }
      }),
      { numRuns: 100 },
    );
  });
});
