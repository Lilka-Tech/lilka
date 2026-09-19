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
      loading: 'on-match',
      matchers: {
        intents: ['deploy'],
        paths: ['infra/**'],
        tools: ['release_service'],
      },
      isPublic: true,
      contentHash: 'abc123',
      version: 4,
      bindings: [{ agentRef: 'agent:release', mode: 'required' }],
    });

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.harness.guides[0]).toEqual(snapshot.harness.guides[0]);
  });

  it('normalizes legacy required-on-match loading without losing Guide content or bindings', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    const guide = {
      ref: 'guide:legacy',
      name: 'Legacy guide',
      description: '',
      kind: 'runbook',
      sourceType: 'managed',
      sourcePath: 'guides/legacy.md',
      contentHash: 'legacy-hash',
      version: 1,
      content: 'Keep this rule.',
      loading: 'required-on-match',
      matchers: { intents: ['deploy'] },
      isPublic: false,
      bindings: [{ agentRef: 'agent:release', mode: 'required' }],
    };
    const parsed = ProjectSnapshotSchema.parse({
      ...snapshot,
      harness: { ...snapshot.harness, guides: [guide] },
    });
    expect(parsed.harness.guides[0]).toMatchObject({
      ...guide,
      loading: 'on-match',
    });
  });

  it('upgrades v10 snapshots with an empty Guide catalog', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT) as unknown as Record<string, unknown>;
    snapshot.schemaVersion = 10;
    const harness = snapshot.harness as Record<string, unknown>;
    delete harness.guides;

    expect(ProjectSnapshotSchema.parse(snapshot).harness.guides).toEqual([]);
  });
});
