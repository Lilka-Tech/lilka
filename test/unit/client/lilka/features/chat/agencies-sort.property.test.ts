import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 2: Agencies are sorted alphabetically by name
 *
 * **Validates: Requirements 2.4**
 *
 * For any set of agencies with distinct names, the displayed list in the
 * sidebar must be sorted such that for every consecutive pair (i, i+1),
 * `name[i].localeCompare(name[i+1]) <= 0`.
 */

// ---------------------------------------------------------------------------
// Minimal agency shape used by the AgenciesSidebar sort
// ---------------------------------------------------------------------------

interface Agency {
  id: string;
  name: string;
  description: string | null;
}

// ---------------------------------------------------------------------------
// Pure sorting logic extracted from AgenciesSidebar.tsx
// ---------------------------------------------------------------------------

/**
 * Replicates:
 * ```ts
 * const sorted = [...agencies].sort((a, b) => a.name.localeCompare(b.name));
 * ```
 */
function sortAgencies(agencies: Agency[]): Agency[] {
  return [...agencies].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a single agency with a random name and description. */
const agencyArb: fc.Arbitrary<Agency> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1, maxLength: 60 }),
  description: fc.oneof(fc.constant(null), fc.string({ minLength: 0, maxLength: 120 })),
});

/** Generates a list of agencies with distinct names (0-20 items). */
const distinctAgencyListArb: fc.Arbitrary<Agency[]> = fc.array(agencyArb, { minLength: 0, maxLength: 20 }).map((agencies) => {
  const seen = new Set<string>();
  return agencies.filter((a) => {
    const lower = a.name.toLowerCase();
    if (seen.has(lower)) return false;
    seen.add(lower);
    return true;
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 2: Agencies are sorted alphabetically by name', () => {
  it('every consecutive pair satisfies name[i].localeCompare(name[i+1]) <= 0', () => {
    fc.assert(
      fc.property(distinctAgencyListArb, (agencies) => {
        const sorted = sortAgencies(agencies);

        for (let i = 0; i < sorted.length - 1; i++) {
          expect(sorted[i].name.localeCompare(sorted[i + 1].name)).toBeLessThanOrEqual(0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('sorting preserves all original agencies (no additions or removals)', () => {
    fc.assert(
      fc.property(distinctAgencyListArb, (agencies) => {
        const sorted = sortAgencies(agencies);

        // Same length
        expect(sorted).toHaveLength(agencies.length);

        // Same set of IDs (order-independent)
        const originalIds = new Set(agencies.map((a) => a.id));
        const sortedIds = new Set(sorted.map((a) => a.id));
        expect(sortedIds).toEqual(originalIds);
      }),
      { numRuns: 100 },
    );
  });

  it('sorting is idempotent: sorting an already-sorted list yields the same result', () => {
    fc.assert(
      fc.property(distinctAgencyListArb, (agencies) => {
        const sorted1 = sortAgencies(agencies);
        const sorted2 = sortAgencies(sorted1);

        expect(sorted2.map((a) => a.id)).toEqual(sorted1.map((a) => a.id));
      }),
      { numRuns: 100 },
    );
  });

  it('sorting does not mutate the original array', () => {
    fc.assert(
      fc.property(distinctAgencyListArb, (agencies) => {
        const originalIds = agencies.map((a) => a.id);
        sortAgencies(agencies);

        // Original array should remain unchanged
        expect(agencies.map((a) => a.id)).toEqual(originalIds);
      }),
      { numRuns: 100 },
    );
  });

  it('a single agency is trivially sorted', () => {
    const singleAgencyArb = fc.array(agencyArb, { minLength: 1, maxLength: 1 });

    fc.assert(
      fc.property(singleAgencyArb, (agencies) => {
        const sorted = sortAgencies(agencies);
        expect(sorted).toHaveLength(1);
        expect(sorted[0].id).toBe(agencies[0].id);
      }),
      { numRuns: 100 },
    );
  });

  it('an empty list remains empty after sorting', () => {
    const sorted = sortAgencies([]);
    expect(sorted).toHaveLength(0);
  });
});
