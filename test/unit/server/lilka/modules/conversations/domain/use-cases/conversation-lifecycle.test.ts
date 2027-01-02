import { describe, expect, it, mock } from 'bun:test';
import { updateConversationState } from '@/server/lilka/conversations/domain/services/update-conversation-state';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { DeleteConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/delete-conversation.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import { CreateConversationSchema, UpdateConversationSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationAdapter } from '@/server/lilka/messages/outbound/adapters/conversation.adapter';

const id = '11111111-1111-4111-8111-111111111111' as const;
const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;
const transitions = { list: (conversation: { transitionLog?: unknown[] }) => conversation.transitionLog ?? [], append: () => [] } as never;
const queryUpdated = { execute: async () => ({ id, title: 'Renamed', archived: true }) } as never;
describe('conversation lifecycle', () => {
  it('rejects whitespace before repository and workspace side effects', async () => {
    expect(CreateConversationSchema.safeParse({ title: ' \t ', kind: 'agent' }).success).toBe(false);
    expect(UpdateConversationSchema.safeParse({ id, title: ' \n ' }).success).toBe(false);
    const write = mock(async () => ({}));
    const repo = { createConversation: write, updateConversation: write } as never;
    const scope = { assertTarget: write } as never;
    await expect(new CreateConversationUseCase(logger, repo, {} as never, scope).execute({ title: '   ' })).rejects.toThrow('título');
    await expect(new UpdateConversationUseCase(logger, repo, scope, transitions, queryUpdated).execute({ id, title: '\t ' })).rejects.toThrow('título');
    expect(write).not.toHaveBeenCalled();
  });
  it('trims rename while retaining identity and other fields', async () => {
    const updateConversation = mock(async (key: string, data: object) => ({ id: key, ...data }));
    const update = new UpdateConversationUseCase(
      logger,
      {
        findConversationMetadataById: async () => ({ id, archived: false, projectId: null, kind: 'agent' }),
        updateConversation,
      } as never,
      {} as never,
      transitions,
      queryUpdated,
    );
    expect(await update.execute({ id, title: ' Renamed ' })).toEqual({ id, title: 'Renamed', archived: true });
  });
  for (const failAt of [null, 'cancel', 'release'] as const) {
    it(`awaits runtime settlement before deleting history/worktree (${failAt ?? 'success'})`, async () => {
      const events: string[] = [];
      const run = {
        queryActiveByConversationId: async () => ({ runId: id }),
        cancel: async () => {
          events.push('cancel');
          if (failAt === 'cancel') throw new Error('cancel failed');
          await Promise.resolve();
          events.push('settled');
        },
      };
      const warm = {
        releaseForConversation: async (key: string) => {
          expect(key).toBe(id);
          events.push('release');
          if (failAt === 'release') throw new Error('release failed');
        },
      };
      const moduleRef = { get: (token: { name: string }) => (token.name === 'ConversationGenerationRunService' ? run : warm) };
      const repo = {
        findConversationMetadataById: async () => ({ id }),
        findSideChildren: async () => [],
        deleteConversation: async () => {
          events.push('delete');
          return { id };
        },
      };
      const worktrees = {
        cleanupOwnedSelection: async () => {
          events.push('worktree');
          return [];
        },
      };
      const deletion = new DeleteConversationUseCase(logger, repo as never, worktrees as never, moduleRef as never);
      if (failAt) {
        await expect(deletion.execute(id)).rejects.toThrow(`${failAt} failed`);
        expect(events).not.toContain('delete');
        expect(events).not.toContain('worktree');
      } else {
        await deletion.execute(id);
        expect(events).toEqual(['cancel', 'settled', 'release', 'delete', 'worktree']);
      }
    });
  }

  it('dispatches stable run boundaries when deleting a project conversation', async () => {
    const projectId = '22222222-2222-4222-8222-222222222222' as const;
    const hookEvents: Array<{ phase: string; projectId?: string; operationKind?: string }> = [];
    const moduleRef = {
      get: (token: { name: string }) =>
        token.name === 'ConversationGenerationRunService'
          ? { queryActiveByConversationId: async () => null, cancel: async () => {} }
          : token.name === 'ScopedLifecycleSink'
            ? { emit: async (event: { phase: string; projectId?: string; operationKind?: string }) => hookEvents.push(event) }
            : { releaseForConversation: async () => {} },
    };
    const repo = {
      findConversationMetadataById: async () => ({ id, projectId, kind: 'agent' }),
      findSideChildren: async () => [],
      deleteConversation: async () => ({ id }),
    };
    const worktrees = { cleanupOwnedSelection: async () => [] };
    const deletion = new DeleteConversationUseCase(logger, repo as never, worktrees as never, moduleRef as never);

    await deletion.execute(id);

    expect(hookEvents.map((event) => [event.phase, event.projectId, event.operationKind])).toEqual([
      ['before', projectId, 'reset'],
      ['before', projectId, 'conversation-delete'],
      ['after', projectId, 'conversation-delete'],
    ]);
  });

  it('skips SessionEnd when deleting an already archived conversation', async () => {
    const projectId = '22222222-2222-4222-8222-222222222222' as const;
    let hookCalled = false;
    const moduleRef = {
      get: (token: { name: string }) =>
        token.name === 'ConversationGenerationRunService'
          ? { queryActiveByConversationId: async () => null, cancel: async () => {} }
          : token.name === 'ScopedLifecycleSink'
            ? {
                emit: async () => {
                  hookCalled = true;
                },
              }
            : { releaseForConversation: async () => {} },
    };
    const deletion = new DeleteConversationUseCase(
      logger,
      {
        findConversationMetadataById: async () => ({ id, projectId, kind: 'agent', archived: true }),
        findSideChildren: async () => [],
        deleteConversation: async () => ({ id }),
      } as never,
      { cleanupOwnedSelection: async () => [] } as never,
      moduleRef as never,
    );

    await deletion.execute(id);

    expect(hookCalled).toBe(false);
  });

  it('rejects archive mutations before repository writes or lifecycle events', async () => {
    const write = mock(async () => ({}));
    const update = new UpdateConversationUseCase(logger, { updateConversation: write } as never, {} as never, transitions, queryUpdated);
    for (const archived of [true, false, null]) {
      expect(UpdateConversationSchema.safeParse({ id, archived }).success).toBe(false);
      await expect(update.execute({ id, archived } as never)).rejects.toThrow('archiving is no longer supported');
    }
    expect(write).not.toHaveBeenCalled();
  });

  it('cascade-deletes hidden side chats before deleting the parent conversation', async () => {
    const childA = '33333333-3333-4333-8333-333333333333' as const;
    const childB = '44444444-4444-4444-8444-444444444444' as const;
    const deleted: string[] = [];
    const sideChildrenByParent: Record<string, Array<{ id: string }>> = {
      [id]: [{ id: childA }, { id: childB }],
      [childA]: [],
      [childB]: [],
    };
    const moduleRef = {
      get: (token: { name: string }) =>
        token.name === 'ConversationGenerationRunService'
          ? { queryActiveByConversationId: async () => null, cancel: async () => {} }
          : { releaseForConversation: async () => {} },
    };
    const repo = {
      findConversationMetadataById: async (key: string) => ({ id: key, projectId: null, kind: 'agent', archived: true }),
      findSideChildren: async (key: string) => sideChildrenByParent[key] ?? [],
      deleteConversation: async (key: string) => {
        deleted.push(key);
        return { id: key };
      },
    };
    const worktrees = { cleanupOwnedSelection: async () => [] };
    const deletion = new DeleteConversationUseCase(logger, repo as never, worktrees as never, moduleRef as never);

    await deletion.execute(id);

    // Children are deleted before the parent.
    expect(deleted).toEqual([childA, childB, id]);
  });

  it('skips worktree cleanup for side chats because the parent owns the shared worktree', async () => {
    const childId = '33333333-3333-4333-8333-333333333333' as const;
    const parentId = '11111111-1111-4111-8111-111111111111' as const;
    const events: string[] = [];
    const moduleRef = {
      get: (token: { name: string }) =>
        token.name === 'ConversationGenerationRunService'
          ? { queryActiveByConversationId: async () => null, cancel: async () => {} }
          : { releaseForConversation: async () => {} },
    };
    const repo = {
      // The deleted conversation is a side chat: it carries parentConversationId.
      findConversationMetadataById: async () => ({
        id: childId,
        projectId: null,
        kind: 'agent',
        archived: true,
        parentConversationId: parentId,
        workspaceSelection: { version: 1, members: [{ managed: true }] },
      }),
      findSideChildren: async () => [],
      deleteConversation: async () => ({
        id: childId,
        parentConversationId: parentId,
        workspaceSelection: { version: 1, members: [{ managed: true }] },
      }),
    };
    const worktrees = {
      cleanupOwnedSelection: async () => {
        events.push('worktree');
        return [];
      },
    };
    const deletion = new DeleteConversationUseCase(logger, repo as never, worktrees as never, moduleRef as never);

    await deletion.execute(childId);

    // The side chat must NOT trigger cleanup of the parent-owned worktree.
    expect(events).not.toContain('worktree');
  });

  it('still cleans up the worktree for a root (non-side) conversation', async () => {
    const rootId = '55555555-5555-4555-8555-555555555555' as const;
    const events: string[] = [];
    const moduleRef = {
      get: (token: { name: string }) =>
        token.name === 'ConversationGenerationRunService'
          ? { queryActiveByConversationId: async () => null, cancel: async () => {} }
          : { releaseForConversation: async () => {} },
    };
    const repo = {
      findConversationMetadataById: async () => ({ id: rootId, projectId: null, kind: 'agent', archived: true, parentConversationId: null }),
      findSideChildren: async () => [],
      deleteConversation: async () => ({ id: rootId, parentConversationId: null, workspaceSelection: { version: 1, members: [] } }),
    };
    const worktrees = {
      cleanupOwnedSelection: async () => {
        events.push('worktree');
        return [];
      },
    };
    const deletion = new DeleteConversationUseCase(logger, repo as never, worktrees as never, moduleRef as never);

    await deletion.execute(rootId);

    expect(events).toContain('worktree');
  });
});

it('clears ACP selections only when the conversation changes agents', async () => {
  const prior = { id, kind: 'agent', targetId: 'cursor-agent', targetName: 'Cursor', acpOptions: { model: 'composer-2.5', mode: 'agent' } };
  const updateConversation = mock(async (key: string, data: object) => ({ ...prior, id: key, ...data }));
  const update = new UpdateConversationUseCase(
    logger,
    { findConversationMetadataById: async () => prior, findLatestMessageId: async () => null, updateConversation } as never,
    { assertTarget: async () => {} } as never,
    transitions,
    queryUpdated,
  );
  await update.execute({ id, targetId: 'opencode-agent' as never, targetName: 'OpenCode' });
  expect(updateConversation.mock.calls[0]?.[1]).toMatchObject({ targetId: 'opencode-agent', acpOptions: null });
  updateConversation.mockClear();
  await update.execute({ id, targetId: 'cursor-agent' as never, targetName: 'Cursor renamed' });
  expect(updateConversation.mock.calls[0]?.[1]).not.toHaveProperty('acpOptions');
  updateConversation.mockClear();
  await update.execute({ id, acpOptions: { model: 'composer-2.5' } });
  expect(updateConversation.mock.calls[0]?.[1]).toMatchObject({ acpOptions: { model: 'composer-2.5' } });
});

describe('conversation settled lifecycle', () => {
  it('accepts settled toggles in schema and forwards settled to repository without rejecting like legacy archived', async () => {
    expect(UpdateConversationSchema.safeParse({ id, settled: true }).success).toBe(true);
    expect(UpdateConversationSchema.safeParse({ id, settled: false }).success).toBe(true);
    const updateConversation = mock(async (key: string, data: object) => ({ id: key, projectId: null, ...data }));
    const update = new UpdateConversationUseCase(logger, { updateConversation } as never, {} as never, transitions, {
      execute: async () => ({ id, title: 'Done', settled: true }),
    } as never);
    const result = await update.execute({ id, settled: true });
    expect(updateConversation.mock.calls[0]?.[1]).toEqual({ settled: true });
    expect(result).toMatchObject({ id, settled: true });
  });

  it('preserves updatedAt and marks portableMetadataDirty when toggling settled alone', async () => {
    const priorUpdatedAt = new Date('2026-01-10T10:00:00.000Z');
    const saved: Array<Record<string, unknown>> = [];
    const repo = {
      manager: { connection: {} },
      findOne: async () => ({
        id,
        title: 'Old thread',
        settled: false,
        updatedAt: priorUpdatedAt,
        portableMetadataUpdatedAt: priorUpdatedAt,
        portableMetadataDirty: false,
      }),
      update: async (_id: string, payload: Record<string, unknown>) => {
        saved.push(payload);
        return { affected: 1 };
      },
    };
    await updateConversationState(repo as never, id, { settled: true });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.settled).toBe(true);
    expect((saved[0]?.updatedAt as Date).getTime()).toBe(priorUpdatedAt.getTime());
    expect(saved[0]?.portableMetadataDirty).toBe(true);
    expect((saved[0]?.portableMetadataUpdatedAt as Date).getTime()).toBeGreaterThan(priorUpdatedAt.getTime());
  });

  it('automatically reopens a settled conversation on new activity via ConversationAdapter.touch', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const adapter = new ConversationAdapter(
      logger,
      {} as never,
      {} as never,
      {
        execute: async (input: Record<string, unknown>) => {
          calls.push(input);
          return { id, settled: false };
        },
      } as never,
    );
    await adapter.touch(id);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ id, settled: false });
    expect(calls[0]?.updatedAt).toBeInstanceOf(Date);
  });
});
