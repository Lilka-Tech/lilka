import { describe, expect, it, mock } from 'bun:test';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { DeleteConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/delete-conversation.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import { CreateConversationSchema, UpdateConversationSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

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
        findConversationById: async () => ({ id, archived: false, projectId: null, kind: 'agent' }),
        updateConversation,
      } as never,
      {} as never,
      transitions,
      queryUpdated,
    );
    expect(await update.execute({ id, title: ' Renamed ', archived: true })).toEqual({ id, title: 'Renamed', archived: true });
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
        findConversationById: async () => ({ id }),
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
      findConversationById: async () => ({ id, projectId, kind: 'agent' }),
      findSideChildren: async () => [],
      deleteConversation: async () => ({ id }),
    };
    const worktrees = { cleanupOwnedSelection: async () => [] };
    const deletion = new DeleteConversationUseCase(logger, repo as never, worktrees as never, moduleRef as never);

    await deletion.execute(id);

    expect(hookEvents.map((event) => [event.phase, event.projectId, event.operationKind])).toEqual([
      ['before', projectId, 'conversation-delete'],
      ['after', projectId, 'conversation-delete'],
    ]);
  });

  it('skips SessionEnd when deleting an already archived conversation', async () => {
    const projectId = '22222222-2222-4222-8222-222222222222' as const;
    let hookCalled = false;
    const lifecycleHooks = {
      emitAndWait: async () => {
        hookCalled = true;
      },
    };
    const moduleRef = {
      get: (token: { name: string }) =>
        token.name === 'ConversationGenerationRunService'
          ? { queryActiveByConversationId: async () => null, cancel: async () => {} }
          : { releaseForConversation: async () => {} },
    };
    const deletion = new DeleteConversationUseCase(
      logger,
      {
        findConversationById: async () => ({ id, projectId, kind: 'agent', archived: true }),
        findSideChildren: async () => [],
        deleteConversation: async () => ({ id }),
      } as never,
      { cleanupOwnedSelection: async () => [] } as never,
      moduleRef as never,
      lifecycleHooks as never,
    );

    await deletion.execute(id);

    expect(hookCalled).toBe(false);
  });

  it('dispatches stable run boundaries when archiving a project conversation', async () => {
    const projectId = '22222222-2222-4222-8222-222222222222' as const;
    const hookEvents: string[] = [];
    const moduleRef = {
      get: () => ({ emit: async (event: { phase: string; operationKind: string }) => hookEvents.push(`${event.operationKind}.${event.phase}`) }),
    };
    const update = new UpdateConversationUseCase(
      logger,
      {
        findConversationById: async () => ({ id, archived: false, projectId, kind: 'agent' }),
        updateConversation: async (_key: string, data: object) => ({ id, projectId, kind: 'agent', ...data }),
      } as never,
      {} as never,
      transitions,
      { execute: async () => ({ id, projectId, kind: 'agent', archived: true }) } as never,
      undefined,
      moduleRef as never,
    );

    await update.execute({ id, archived: true });

    expect(hookEvents).toEqual(['conversation-archive.before', 'conversation-archive.after']);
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
      findConversationById: async (key: string) => ({ id: key, projectId: null, kind: 'agent', archived: true }),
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
      findConversationById: async () => ({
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
      findConversationById: async () => ({ id: rootId, projectId: null, kind: 'agent', archived: true, parentConversationId: null }),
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
    { findConversationById: async () => prior, updateConversation } as never,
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
