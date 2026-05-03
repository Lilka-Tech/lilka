import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { AgencyVersionItemResponse } from '@/server/lilka/agency-versions/inbound/response-dtos/agency-version.response-dto';

/**
 * Property 7: Kanban header displays correct agency information
 *
 * **Validates: Requirements 5.1, 5.2**
 *
 * For any agency with name, emoji, and version (or without version),
 * the header must display the agency name and emoji, and the label of
 * the current version (or "draft" if no version exists).
 */

// ---------------------------------------------------------------------------
// Pure logic extracted from useAgencyKanban (same derivation rules)
// ---------------------------------------------------------------------------

interface AgencyLike {
  name: string;
  emoji: string | null;
}

function deriveHeaderInfo(
  agency: AgencyLike | null,
  versions: AgencyVersionItemResponse[],
): { agencyName: string; agencyEmoji: string | null; currentVersionLabel: string } {
  const agencyName = agency?.name ?? '';
  const agencyEmoji = agency?.emoji ?? null;
  const currentVersion = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
  const currentVersionLabel = currentVersion?.versionLabel ?? 'draft';
  return { agencyName, agencyEmoji, currentVersionLabel };
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a non-empty agency name. */
const agencyNameArb: fc.Arbitrary<string> = fc.string({ minLength: 1, maxLength: 60 });

/** Generates an emoji string or null. */
const agencyEmojiArb: fc.Arbitrary<string | null> = fc.oneof(
  fc.constant(null as string | null),
  fc.constantFrom('🤖', '🚀', '📊', '🎯', '💡', '🔧', '⚡', '🌟'),
);

/** Generates a minimal AgencyLike. */
const agencyArb: fc.Arbitrary<AgencyLike> = fc.record({
  name: agencyNameArb,
  emoji: agencyEmojiArb,
});

/** Generates a version label string. */
const versionLabelArb: fc.Arbitrary<string> = fc.stringMatching(/^v\d+\.\d+\.\d+$/).filter((s) => s.length <= 20);

/** Generates a minimal AgencyVersionItemResponse. */
function versionArb(isCurrent: boolean): fc.Arbitrary<AgencyVersionItemResponse> {
  return fc.record({
    id: fc.uuid(),
    agencyId: fc.uuid(),
    versionLabel: versionLabelArb,
    message: fc.string({ minLength: 1, maxLength: 100 }),
    authorName: fc.string({ minLength: 1, maxLength: 50 }),
    runCount: fc.nat({ max: 1000 }),
    createdAt: fc.integer({ min: 1704067200000, max: 1767225600000 }).map((ms) => new Date(ms).toISOString()),
    isCurrent: fc.constant(isCurrent),
  }) as fc.Arbitrary<AgencyVersionItemResponse>;
}

/**
 * Generates a list of versions where exactly one is marked as current.
 * Returns 1-5 versions with exactly one having isCurrent=true.
 */
const versionsWithCurrentArb: fc.Arbitrary<AgencyVersionItemResponse[]> = fc.integer({ min: 1, max: 5 }).chain((count) => {
  // Pick which index will be the current version
  return fc.integer({ min: 0, max: count - 1 }).chain((currentIdx) => {
    const arbs = Array.from({ length: count }, (_, i) => versionArb(i === currentIdx));
    return fc.tuple(...arbs).map((versions) => versions as AgencyVersionItemResponse[]);
  });
});

/**
 * Generates a list of versions where none is marked as current.
 * Returns 1-5 versions all with isCurrent=false.
 */
const versionsWithoutCurrentArb: fc.Arbitrary<AgencyVersionItemResponse[]> = fc.array(versionArb(false), {
  minLength: 1,
  maxLength: 5,
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 7: Kanban header displays correct agency information', () => {
  it('agencyName equals the agency name when agency is present', () => {
    fc.assert(
      fc.property(agencyArb, (agency) => {
        const result = deriveHeaderInfo(agency, []);
        expect(result.agencyName).toBe(agency.name);
      }),
      { numRuns: 100 },
    );
  });

  it('agencyName is empty string when agency is null', () => {
    const result = deriveHeaderInfo(null, []);
    expect(result.agencyName).toBe('');
  });

  it('agencyEmoji equals the agency emoji when agency is present', () => {
    fc.assert(
      fc.property(agencyArb, (agency) => {
        const result = deriveHeaderInfo(agency, []);
        expect(result.agencyEmoji).toBe(agency.emoji);
      }),
      { numRuns: 100 },
    );
  });

  it('agencyEmoji is null when agency is null', () => {
    const result = deriveHeaderInfo(null, []);
    expect(result.agencyEmoji).toBeNull();
  });

  it('currentVersionLabel equals the versionLabel of the version marked as current', () => {
    fc.assert(
      fc.property(agencyArb, versionsWithCurrentArb, (agency, versions) => {
        const result = deriveHeaderInfo(agency, versions);
        const expectedCurrent = versions.find((v) => v.isCurrent)!;
        expect(result.currentVersionLabel).toBe(expectedCurrent.versionLabel);
      }),
      { numRuns: 100 },
    );
  });

  it('currentVersionLabel falls back to first version label when no version is marked as current', () => {
    fc.assert(
      fc.property(agencyArb, versionsWithoutCurrentArb, (agency, versions) => {
        const result = deriveHeaderInfo(agency, versions);
        expect(result.currentVersionLabel).toBe(versions[0].versionLabel);
      }),
      { numRuns: 100 },
    );
  });

  it('currentVersionLabel is "draft" when versions list is empty', () => {
    fc.assert(
      fc.property(agencyArb, (agency) => {
        const result = deriveHeaderInfo(agency, []);
        expect(result.currentVersionLabel).toBe('draft');
      }),
      { numRuns: 100 },
    );
  });

  it('header info is consistent for any combination of agency and versions', () => {
    const versionsArb: fc.Arbitrary<AgencyVersionItemResponse[]> = fc.oneof(
      fc.constant([] as AgencyVersionItemResponse[]),
      versionsWithCurrentArb,
      versionsWithoutCurrentArb,
    );

    fc.assert(
      fc.property(fc.oneof(agencyArb, fc.constant(null as AgencyLike | null)), versionsArb, (agency, versions) => {
        const result = deriveHeaderInfo(agency, versions);

        // Name is always agency name or empty
        expect(result.agencyName).toBe(agency?.name ?? '');

        // Emoji is always agency emoji or null
        expect(result.agencyEmoji).toBe(agency?.emoji ?? null);

        // Version label follows the fallback chain
        const currentVersion = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
        const expectedLabel = currentVersion?.versionLabel ?? 'draft';
        expect(result.currentVersionLabel).toBe(expectedLabel);
      }),
      { numRuns: 100 },
    );
  });
});
