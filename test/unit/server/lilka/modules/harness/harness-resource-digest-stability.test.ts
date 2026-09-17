import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';

/**
 * The Harness projection wrote a resource digest from the in-memory DB value but
 * verified it against the value re-parsed from disk. Any YAML serialization
 * asymmetry (folded scalars, whitespace, null handling) silently drifted the two
 * digests apart, making the projection fail forever with
 * "Harness resource changed outside projection" without any real external edit.
 *
 * The fix digests the canonicalized (write→read round-tripped) value on the write
 * path. These tests pin that the canonicalized digest is stable across a further
 * round-trip, so the verify read-back always matches by construction.
 */

function resourceDigest(value: unknown): string {
  const canonical = JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item,
  );
  return createHash('sha256').update(canonical).digest('hex');
}

function makeParser(): HarnessManifestParser {
  return new HarnessManifestParser(new HarnessSecurityService());
}

describe('HarnessManifestParser.canonicalizeUnknown — digest stability', () => {
  it('is idempotent: digest(canonicalize(v)) === digest(canonicalize(canonicalize(v)))', () => {
    const parser = makeParser();
    const value = {
      agentRef: null,
      enabled: false,
      hooks: [],
      key: 'context-compression',
      modelRef: null,
      prompts: { executorKind: 'acp' },
      ref: 'behavior:context-compression',
      sharedPrompt: null,
      steps: [],
      systemPrompt:
        'You are performing a CONTEXT CHECKPOINT COMPACTION. Create a handoff summary for another LLM that will resume the task.\n\nInclude:\n\n* Current progress\n* Constraints\n\nWrite in English. Do not use emojis.',
      taskPrompt: 'Summarize the conversation below into a compact, faithful summary that preserves goals and referenced identifiers.',
      triggerActive: false,
      triggerCron: null,
      triggerTimezone: null,
    };

    const once = parser.canonicalizeUnknown(value, 'behavior.yaml');
    const twice = parser.canonicalizeUnknown(once, 'behavior.yaml');
    expect(resourceDigest(once)).toBe(resourceDigest(twice));
  });

  it('write-path digest matches the value read back from the serialized form', () => {
    const parser = makeParser();
    const value = { a: 'x', nested: { b: [1, 2, 3], c: null }, long: 'y'.repeat(300), folded: 'line one\nline two\n' };

    // Simulates migrateV4: write digest is taken from canonicalize(value); the
    // verify path re-parses the written bytes. They must be equal.
    const writeDigest = resourceDigest(parser.canonicalizeUnknown(value));
    const readBack = parser.parseUnknown(parser.stringifyUnknown(value), 'resource');
    expect(resourceDigest(readBack)).toBe(writeDigest);
  });

  it('preserves distinct content (canonicalization is not lossy for real fields)', () => {
    const parser = makeParser();
    const a = parser.canonicalizeUnknown({ enabled: true, key: 'a' });
    const b = parser.canonicalizeUnknown({ enabled: false, key: 'a' });
    expect(resourceDigest(a)).not.toBe(resourceDigest(b));
  });
});
