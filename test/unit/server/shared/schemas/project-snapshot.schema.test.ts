import { describe, expect, test } from 'bun:test';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { ProjectSnapshotV1Schema } from '@/server/shared/schemas/project-snapshot.schema';

describe('ProjectSnapshotV1Schema', () => {
  test('accepts a valid v1 snapshot', () => {
    const result = ProjectSnapshotV1Schema.safeParse({
      schemaVersion: 1,
      meta: {
        name: 'Team project',
        emoji: 'TP',
        description: 'Shared harness',
        visibility: ProjectVisibility.SHARED,
        linkedAgentRefs: ['agent:agent-1'],
        linkedAgencyRefs: ['agency:agency-1'],
        remoteVersion: 2,
      },
      harness: {
        agents: [{ ref: 'agent:agent-1', name: 'Planner', description: 'Plans work', emoji: 'P' }],
        agencies: [{ ref: 'agency:agency-1', name: 'Delivery', description: 'Runs workflows', emoji: null }],
      },
      memories: {
        entries: [
          {
            ref: 'memory:memory-1',
            title: 'Decision',
            content: 'Use snapshot sync',
            tags: ['sync'],
            active: true,
            source: 'project-sync',
            updatedAt: '2026-06-09T12:00:00.000Z',
          },
        ],
        scopeSetting: {
          enabled: true,
          maxContextEntries: 12,
          config: { strategy: 'default' },
        },
      },
      conversations: {
        items: [
          {
            ref: 'conversation:conversation-1',
            title: 'Kickoff',
            kind: ConversationKind.AGENT,
            surface: ConversationSurface.CHAT,
            targetRef: 'agent:agent-1',
            targetName: 'Planner',
            pinned: false,
            updatedAt: '2026-06-09T12:00:00.000Z',
            messages: [
              {
                ref: 'message:message-1',
                role: MessageRole.USER,
                content: 'Hello',
                input: 'Hello',
                output: null,
                createdAt: '2026-06-09T12:01:00.000Z',
              },
            ],
          },
        ],
      },
    });

    expect(result.success).toBe(true);
  });

  test('rejects snapshots with unsupported versions', () => {
    const result = ProjectSnapshotV1Schema.safeParse({
      schemaVersion: 2,
      meta: {
        name: 'Future',
        visibility: ProjectVisibility.PRIVATE,
        linkedAgentRefs: [],
        linkedAgencyRefs: [],
      },
      harness: { agents: [], agencies: [] },
      memories: { entries: [] },
      conversations: { items: [] },
    });

    expect(result.success).toBe(false);
  });

  test('rejects snapshots missing required sections', () => {
    const result = ProjectSnapshotV1Schema.safeParse({
      schemaVersion: 1,
      meta: {
        name: 'Incomplete',
        visibility: ProjectVisibility.PRIVATE,
        linkedAgentRefs: [],
        linkedAgencyRefs: [],
      },
    });

    expect(result.success).toBe(false);
  });
});
