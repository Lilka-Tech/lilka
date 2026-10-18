import { describe, expect, it } from 'bun:test';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('removed project guides compatibility', () => {
  it('accepts older snapshots while discarding their removed guide catalog', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    const parsed = ProjectSnapshotSchema.parse({
      ...snapshot,
      harness: { ...snapshot.harness, guides: [{ ref: 'guide:legacy', content: 'Old instructions' }] },
    });
    expect(parsed.harness).not.toHaveProperty('guides');
    expect(parsed.harness.skills).toEqual(snapshot.harness.skills);
  });

  it('upgrades v10 snapshots without reintroducing a guide catalog', () => {
    const parsed = ProjectSnapshotSchema.parse({ ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 10 });
    expect(parsed.harness).not.toHaveProperty('guides');
  });
});
