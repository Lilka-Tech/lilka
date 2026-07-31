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
        agents: [
          {
            ref: 'agent:agent-1',
            name: 'Planner',
            description: 'Plans work',
            modelRequirement: { supportsTools: true, supportsStreaming: true, inputModalities: [], outputModalities: [] },
          },
        ],
        agencies: [{ ref: 'agency:agency-1', name: 'Delivery', description: 'Ships work', steps: [] }],
        mcps: [],
        skills: [],
      },
      memories: {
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
      browserSessions: [],
      recordings: [],
      triggers: [],
      improvements: [],
    };

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.schemaVersion).toBe(PROJECT_SNAPSHOT_SCHEMA_VERSION);
    expect(parsed.meta.name).toBe('Shared workspace');
    expect(parsed.memories.entries).toHaveLength(1);
    expect(parsed.conversations.items).toHaveLength(1);
  });

  it('rejects unsupported schema versions', () => {
    expect(() =>
      ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        schemaVersion: 99,
      }),
    ).toThrow();
  });
});
