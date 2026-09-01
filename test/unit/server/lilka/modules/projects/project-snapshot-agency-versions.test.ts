import { describe, expect, it } from 'bun:test';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('project snapshot agency version contract', () => {
  it('round-trips graph agency version history and the current marker', () => {
    const versions = [
      { version: 0, snapshotJson: { name: 'Initial', steps: [] }, isCurrent: false },
      { version: 1, snapshotJson: { name: 'Current', steps: [{ name: 'Review' }] }, isCurrent: true },
    ];
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agencies: [{ ref: 'agency:one', name: 'Agency', description: 'desc', entryStepRef: null, steps: [], versions }],
      },
    });

    const transported = ProjectSnapshotSchema.parse(JSON.parse(JSON.stringify(snapshot)));
    expect(transported.harness.agencies[0]?.versions).toEqual(versions);
    expect(transported.harness.agencies[0]?.versions.filter((version) => version.isCurrent)).toHaveLength(1);
  });
});
