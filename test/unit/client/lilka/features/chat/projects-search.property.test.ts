import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 12: Busca de projetos é case-insensitive
 *
 * **Validates: Requirements 7.6**
 *
 * For any project with name N and any substring S of N in any combination
 * of upper/lower case, searching for S must include the project in results.
 */

/**
 * Pure filtering logic extracted from ProjectsSidebar.
 * Replicates: `sorted.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))`
 */
function filterProjectsByName(projects: { id: string; name: string }[], query: string): { id: string; name: string }[] {
  const q = query.trim().toLowerCase();
  if (!q) return projects;
  return projects.filter((p) => p.name.toLowerCase().includes(q));
}

/**
 * Arbitrary that generates a non-empty project name (1-100 chars)
 * using printable ASCII characters to ensure meaningful search strings.
 */
const projectNameArb = fc.string({ minLength: 1, maxLength: 100 }).filter((s) => s.trim().length > 0);

/**
 * Arbitrary that takes a string and returns a random substring of it.
 * The substring is guaranteed to be non-empty.
 */
function substringOf(source: string): fc.Arbitrary<string> {
  if (source.length === 0) return fc.constant('');
  return fc
    .tuple(fc.integer({ min: 0, max: source.length - 1 }), fc.integer({ min: 1, max: source.length }))
    .filter(([start, end]) => start < end)
    .map(([start, end]) => source.slice(start, end));
}

/**
 * Arbitrary that randomly changes the case of each character in a string.
 * This produces variations like "Hello" → "hELlO", "HELLO", "hello", etc.
 */
function randomCase(source: string): fc.Arbitrary<string> {
  return fc.array(fc.boolean(), { minLength: source.length, maxLength: source.length }).map((flags) =>
    source
      .split('')
      .map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase()))
      .join(''),
  );
}

describe('Property 12: Busca de projetos é case-insensitive', () => {
  it('searching with any case variation of a substring always includes the project', () => {
    fc.assert(
      fc.property(
        projectNameArb.chain((name) =>
          substringOf(name).chain((sub) =>
            randomCase(sub).map((casedSub) => ({
              name,
              substring: sub,
              query: casedSub,
            })),
          ),
        ),
        ({ name, query }) => {
          const projects = [{ id: 'test-id', name }];
          const results = filterProjectsByName(projects, query);

          // The project must always be found regardless of query case
          expect(results).toHaveLength(1);
          expect(results[0].id).toBe('test-id');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('searching with exact name in any case always returns the project', () => {
    fc.assert(
      fc.property(
        projectNameArb.chain((name) =>
          randomCase(name).map((casedName) => ({
            name,
            query: casedName,
          })),
        ),
        ({ name, query }) => {
          const projects = [{ id: 'test-id', name }];
          const results = filterProjectsByName(projects, query);

          expect(results).toHaveLength(1);
          expect(results[0].id).toBe('test-id');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('searching with a non-matching query excludes the project', () => {
    fc.assert(
      fc.property(
        projectNameArb,
        fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0),
        (name, query) => {
          const projects = [{ id: 'test-id', name }];
          const results = filterProjectsByName(projects, query);

          // If the query (case-insensitive) is NOT a substring of the name,
          // the project must NOT be in results
          if (!name.toLowerCase().includes(query.trim().toLowerCase())) {
            expect(results).toHaveLength(0);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('empty or whitespace-only query returns all projects', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.uuid(),
            name: projectNameArb,
          }),
          { minLength: 0, maxLength: 10 },
        ),
        fc.constantFrom('', ' ', '  ', '   '),
        (projects, whitespaceQuery) => {
          const results = filterProjectsByName(projects, whitespaceQuery);
          expect(results).toHaveLength(projects.length);
        },
      ),
      { numRuns: 100 },
    );
  });
});
