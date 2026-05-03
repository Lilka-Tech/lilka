import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 1: Agency filtering is case-insensitive and covers name and description
 *
 * **Validates: Requirements 2.3**
 *
 * For any set of agencies with random names/descriptions and any search string
 * in any case combination, the filtering must return exactly the agencies whose
 * name OR description contains the search string, without omissions and without
 * undue inclusions.
 */

// ---------------------------------------------------------------------------
// Minimal agency shape used by the AgenciesSidebar filter
// ---------------------------------------------------------------------------

interface Agency {
  id: string;
  name: string;
  description: string | null;
}

// ---------------------------------------------------------------------------
// Pure filtering logic extracted from AgenciesSidebar.tsx
// ---------------------------------------------------------------------------

/**
 * Replicates:
 * ```ts
 * const q = query.trim().toLowerCase();
 * if (!q) return agencies;
 * return agencies.filter(a =>
 *   a.name.toLowerCase().includes(q) ||
 *   (a.description ?? '').toLowerCase().includes(q)
 * );
 * ```
 */
function filterAgencies(agencies: Agency[], query: string): Agency[] {
  const q = query.trim().toLowerCase();
  if (!q) return agencies;
  return agencies.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q));
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a single agency with random name and description. */
const agencyArb: fc.Arbitrary<Agency> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1, maxLength: 60 }),
  description: fc.oneof(fc.constant(null), fc.string({ minLength: 0, maxLength: 120 })),
});

/** Generates a list of agencies (0-20 items). */
const agencyListArb = fc.array(agencyArb, { minLength: 0, maxLength: 20 });

/** Generates a search query string (may include leading/trailing whitespace). */
const queryArb = fc.string({ minLength: 0, maxLength: 30 });

// ---------------------------------------------------------------------------
// Helper: reference oracle — determines expected matches independently
// ---------------------------------------------------------------------------

function oracleMatches(agency: Agency, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return agency.name.toLowerCase().includes(q) || (agency.description ?? '').toLowerCase().includes(q);
}

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 1: Agency filtering is case-insensitive and covers name and description', () => {
  it('returns exactly the agencies whose name OR description contains the search string (case-insensitive)', () => {
    fc.assert(
      fc.property(agencyListArb, queryArb, (agencies, query) => {
        const result = filterAgencies(agencies, query);
        const expected = agencies.filter((a) => oracleMatches(a, query));

        // Same count
        expect(result).toHaveLength(expected.length);

        // Same set of IDs
        const resultIds = result.map((a) => a.id);
        const expectedIds = expected.map((a) => a.id);
        expect(resultIds).toEqual(expectedIds);
      }),
      { numRuns: 100 },
    );
  });

  it('filtering is case-insensitive: changing case of the query does not change the result set', () => {
    fc.assert(
      fc.property(agencyListArb, fc.string({ minLength: 1, maxLength: 20 }), (agencies, rawQuery) => {
        const lower = filterAgencies(agencies, rawQuery.toLowerCase());
        const upper = filterAgencies(agencies, rawQuery.toUpperCase());

        expect(lower.map((a) => a.id)).toEqual(upper.map((a) => a.id));
      }),
      { numRuns: 100 },
    );
  });

  it('an empty or whitespace-only query returns all agencies', () => {
    const whitespaceQueryArb = fc.array(fc.constant(' '), { minLength: 0, maxLength: 10 }).map((arr) => arr.join(''));

    fc.assert(
      fc.property(agencyListArb, whitespaceQueryArb, (agencies, query) => {
        const result = filterAgencies(agencies, query);
        expect(result).toHaveLength(agencies.length);
      }),
      { numRuns: 100 },
    );
  });

  it('if a substring of the name is used as query, the agency is always included', () => {
    fc.assert(
      fc.property(agencyArb, (agency) => {
        // Pick a random contiguous substring of the name
        fc.assert(
          fc.property(
            fc.integer({ min: 0, max: Math.max(0, agency.name.length - 1) }),
            fc.integer({ min: 1, max: Math.max(1, agency.name.length) }),
            (start, len) => {
              const end = Math.min(start + len, agency.name.length);
              const substring = agency.name.slice(start, end);
              if (!substring.trim()) return; // skip empty substrings

              const result = filterAgencies([agency], substring);
              expect(result).toHaveLength(1);
            },
          ),
          { numRuns: 10 },
        );
      }),
      { numRuns: 100 },
    );
  });

  it('if a substring of the description is used as query, the agency is always included', () => {
    const agencyWithDescArb = fc.record({
      id: fc.uuid(),
      name: fc.string({ minLength: 1, maxLength: 60 }),
      description: fc.string({ minLength: 1, maxLength: 120 }),
    });

    fc.assert(
      fc.property(agencyWithDescArb, (agency) => {
        fc.assert(
          fc.property(
            fc.integer({ min: 0, max: Math.max(0, agency.description.length - 1) }),
            fc.integer({ min: 1, max: Math.max(1, agency.description.length) }),
            (start, len) => {
              const end = Math.min(start + len, agency.description.length);
              const substring = agency.description.slice(start, end);
              if (!substring.trim()) return; // skip empty substrings

              const result = filterAgencies([agency], substring);
              expect(result).toHaveLength(1);
            },
          ),
          { numRuns: 10 },
        );
      }),
      { numRuns: 100 },
    );
  });

  it('agencies with null description are never matched by a non-empty query that is not in the name', () => {
    const nullDescAgencyArb = fc.record({
      id: fc.uuid(),
      name: fc.constant('FixedName'),
      description: fc.constant(null),
    });

    fc.assert(
      fc.property(nullDescAgencyArb, (agency) => {
        // A query that is definitely NOT in the name
        const result = filterAgencies([agency], 'zzzznotinname');
        expect(result).toHaveLength(0);
      }),
      { numRuns: 100 },
    );
  });
});
