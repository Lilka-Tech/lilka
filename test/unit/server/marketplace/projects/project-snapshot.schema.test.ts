import { describe, expect, it } from 'bun:test';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT, PROJECT_SNAPSHOT_SCHEMA_VERSION, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('ProjectSnapshotSchema', () => {
  it('accepts the canonical empty snapshot', () => {
    expect(ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT)).toEqual(EMPTY_PROJECT_SNAPSHOT);
  });

  it('accepts populated harness, memories, and conversations', () => {
    const snapshot = {
      schemaVersion: PROJECT_SNAPSHOT_SCHEMA_VERSION,
      meta: {
        name: 'Shared workspace',
        emoji: 'S',
        description: 'Team project',
        visibility: ProjectVisibility.SHARED,
        linkedAgentRefs: ['agent:agent-1'],
        linkedAgencyRefs: ['agency:agency-1'],
        remoteVersion: 2,
      },
      harness: {
        providers: [
          {
            ref: 'provider:p1',
            name: 'OpenAI compatible',
            baseUrl: 'https://example.test/v1',
            billingMode: 'metered',
            authFields: [{ target: 'header', name: 'Authorization' }],
          },
        ],
        models: [
          {
            ref: 'model:m1',
            providerRef: 'provider:p1',
            name: 'fixture-model',
            supportsTools: true,
            supportsStreaming: true,
            pricePerMTokensCachedIn: 0.5,
          },
        ],
        agents: [
          {
            ref: 'agent:agent-1',
            name: 'Planner',
            description: 'Plans work',
            modelRef: 'model:m1',
          },
        ],
        agencies: [{ ref: 'agency:agency-1', name: 'Delivery', description: 'Ships work', entryStepRef: null, steps: [] }],
        mcps: [],
        skills: [],
      },
      memories: {
        profile: { content: '# Project memory', active: true, version: 1, updatedAt: '2026-01-01T00:00:00.000Z' },
        entries: [
          {
            ref: 'memory:memory-1',
            title: 'Preference',
            content: 'Use Bun',
            active: true,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        scopeSetting: {
          enabled: true,
          maxContextEntries: 8,
          config: null,
        },
      },
      conversations: {
        items: [
          {
            ref: 'conversation:conversation-1',
            title: 'Kickoff',
            kind: 'agent',
            surface: 'chat',
            updatedAt: '2026-01-01T00:00:00.000Z',
            messages: [
              {
                ref: 'message:message-1',
                role: 'user',
                content: 'Hello',
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
          },
        ],
      },
      tasks: { items: [], revisions: [], comments: [], traces: [] },
      recordings: [],
      triggers: [],
      improvements: [],
    };

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.schemaVersion).toBe(PROJECT_SNAPSHOT_SCHEMA_VERSION);
    expect(parsed.meta.name).toBe('Shared workspace');
    expect(parsed.memories.entries).toHaveLength(1);
    expect(parsed.conversations.items).toHaveLength(1);
    expect(parsed.harness.providers[0].billingMode).toBe('metered');
    expect(parsed.harness.models[0].pricePerMTokensCachedIn).toBe(0.5);
  });

  it('rejects unsupported schema versions', () => {
    expect(() =>
      ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        schemaVersion: 99,
      }),
    ).toThrow();
  });

  it('rejects legacy browser session collections', () => {
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, browserSessions: [] }).success).toBe(false);
  });

  it('keeps provider metadata but strips auth values and rejects private user memory', () => {
    const withProvider = structuredClone(EMPTY_PROJECT_SNAPSHOT) as any;
    withProvider.harness.providers.push({
      ref: 'provider:portable',
      name: 'Portable',
      baseUrl: 'https://provider.example/v1',
      authFields: [{ target: 'header', name: 'Authorization', prefix: 'Bearer ', value: 'must-not-travel' }],
    });
    const parsed = ProjectSnapshotSchema.parse(withProvider);
    expect(JSON.stringify(parsed)).not.toContain('must-not-travel');
    expect(parsed.harness.providers[0]?.authFields[0]).toEqual({ target: 'header', name: 'Authorization', prefix: 'Bearer ' });
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, userMemory: { profile: 'private' } }).success).toBe(false);
  });
});
