import { describe, expect, it } from 'bun:test';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('project snapshot Guides', () => {
  it('round-trips portable content, origin, matchers and agent bindings', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.guides.push({
      ref: 'guide:release-runbook',
      name: 'Release runbook',
      description: 'Production release rules',
      kind: 'runbook',
      sourceType: 'workspace-file',
      sourcePath: 'docs/release.md',
      content: '# Release safely',
      loading: 'required-on-match',
      matchers: { intents: ['deploy'], paths: ['infra/**'], tools: ['release_service'] },
      isPublic: true,
      contentHash: 'abc123',
      version: 4,
      bindings: [{ agentRef: 'agent:release', mode: 'required' }],
    });

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.harness.guides[0]).toEqual(snapshot.harness.guides[0]);
  });

  it('upgrades v10 snapshots with an empty Guide catalog', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT) as unknown as Record<string, unknown>;
    snapshot.schemaVersion = 10;
    const harness = snapshot.harness as Record<string, unknown>;
    delete harness.guides;

    expect(ProjectSnapshotSchema.parse(snapshot).harness.guides).toEqual([]);
  });
});
