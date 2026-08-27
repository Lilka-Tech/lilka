import { describe, expect, it } from 'bun:test';
import * as os from 'node:os';
import { ConversationWorkspaceResolverService } from '@/server/lilka/workspace-lineages/domain/services/conversation-workspace-resolver.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConversationWorkspaceResolverService', () => {
  it('does not provision a workspace for the default home project', async () => {
    const conversations = { findOne: async () => ({ id: 'conversation-1', projectId: 'project-1' }) };
    const projects = { findOne: async () => ({ id: 'project-1', localFolderPath: os.homedir() }) };
    const git = { canonicalRepositoryPath: () => Promise.reject(new Error('must not run')) };
    const resolver = new ConversationWorkspaceResolverService(
      createPinoLoggerMock() as any,
      conversations as any,
      projects as any,
      { findById: async () => null, findByRootConversationId: async () => null } as any,
      git as any,
    );

    expect(await resolver.resolve('conversation-1', 'project-1')).toBeNull();
  });

  it('creates once and then resolves the persisted conversation worktree', async () => {
    const conversation: any = { id: 'conversation-1', projectId: 'project-1', linkedTaskId: null, workspaceLineageId: null };
    const conversations = {
      findOne: async () => conversation,
      update: async (_id: string, update: any) => Object.assign(conversation, update),
    };
    const projects = { findOne: async () => ({ id: 'project-1', localFolderPath: '/repo' }) };
    let lineage: any = null;
    const lineages = {
      findById: async (id: string) => (lineage?.id === id ? lineage : null),
      findByRootConversationId: async () => lineage,
      create: async (input: any) => (lineage = { id: 'lineage-1', ...input }),
    };
    let created = 0;
    const git = {
      canonicalRepositoryPath: async () => '/repo',
      resolveCommit: async () => 'a'.repeat(40),
      createSafeCheckpoint: async (_path: string, sha: string) => sha,
      currentBranch: async () => 'main',
      isRegisteredWorktree: async () => true,
      createConversationWorktree: async () => {
        created += 1;
        return { path: '/home/test/.lilka/workspaces/conversation-1', branch: 'lilka/conversation-conversa' };
      },
    };
    const resolver = new ConversationWorkspaceResolverService(
      createPinoLoggerMock() as any,
      conversations as any,
      projects as any,
      lineages as any,
      git as any,
    );

    const first = await resolver.resolve('conversation-1', 'project-1');
    const second = await resolver.resolve('conversation-1', 'project-1');

    expect(first?.worktreePath).toContain('conversation-1');
    expect(second?.lineage.id).toBe('lineage-1');
    expect(conversation.workspaceLineageId).toBe('lineage-1');
    expect(created).toBe(1);
  });

  it('repairs a missing persisted worktree from the lineage continuation head', async () => {
    const lineage: any = {
      id: 'lineage-1',
      repositoryPath: '/repo',
      destinationBranch: 'main',
      baseSha: 'checkpoint',
      continuationHeadSha: 'agent-head',
      activeWorktreePath: '/missing/worktree',
      activeBranch: 'lilka/conversation-conversa',
      status: 'active',
    };
    let reopenedAt = '';
    const resolver = new ConversationWorkspaceResolverService(
      createPinoLoggerMock() as any,
      { findOne: async () => ({ id: 'conversation-1', projectId: 'project-1', workspaceLineageId: 'lineage-1' }) } as any,
      { findOne: async () => ({ id: 'project-1', localFolderPath: '/repo' }) } as any,
      { findById: async () => lineage, update: async (_id: string, update: any) => Object.assign(lineage, update) } as any,
      {
        canonicalRepositoryPath: async () => '/repo',
        isRegisteredWorktree: async () => false,
        registeredWorktreeBranchForPath: async () => null,
        createConversationWorktree: async (_repo: string, _conversation: string, sha: string) => {
          reopenedAt = sha;
          return { path: '/repaired/worktree', branch: 'lilka/conversation-conversa' };
        },
      } as any,
    );

    const workspace = await resolver.resolve('conversation-1', 'project-1');
    expect(reopenedAt).toBe('agent-head');
    expect(workspace?.worktreePath).toBe('/repaired/worktree');
  });

  it('reopens a cleaned promoted workspace at the current destination head', async () => {
    const lineage: any = {
      id: 'lineage-1',
      repositoryPath: '/repo',
      destinationBranch: 'main',
      baseSha: 'old',
      continuationHeadSha: 'old',
      activeWorktreePath: null,
      status: 'promoted',
    };
    const resolver = new ConversationWorkspaceResolverService(
      createPinoLoggerMock() as any,
      { findOne: async () => ({ id: 'conversation-1', projectId: 'project-1', workspaceLineageId: 'lineage-1' }) } as any,
      { findOne: async () => ({ id: 'project-1', localFolderPath: '/repo' }) } as any,
      {
        findById: async () => lineage,
        update: async (_id: string, update: any) => Object.assign(lineage, update),
      } as any,
      {
        canonicalRepositoryPath: async () => '/repo',
        resolveCommit: async () => 'new-destination-head',
        createConversationWorktree: async () => ({ path: '/home/test/.lilka/workspaces/conversation-1', branch: 'lilka/conversation-conversa' }),
      } as any,
    );

    const workspace = await resolver.resolve('conversation-1', 'project-1');
    expect(workspace?.baseSha).toBe('new-destination-head');
    expect(workspace?.lineage.status).toBe('active');
    expect(workspace?.worktreePath).toContain('/.lilka/workspaces/');
  });

  it('rejects cross-project access before resolving a workspace', async () => {
    const resolver = new ConversationWorkspaceResolverService(
      createPinoLoggerMock() as any,
      { findOne: async () => ({ id: 'conversation-1', projectId: 'project-1' }) } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    expect(resolver.resolve('conversation-1', 'project-2')).rejects.toThrow('CONVERSATION_PROJECT_MISMATCH');
  });

  it('checks each concurrent caller project before sharing an in-flight resolution', async () => {
    let releaseProject!: () => void;
    const projectBlocked = new Promise<void>((resolve) => {
      releaseProject = resolve;
    });
    const resolver = new ConversationWorkspaceResolverService(
      createPinoLoggerMock() as any,
      { findOne: async () => ({ id: 'conversation-1', projectId: 'project-1' }) } as any,
      {
        findOne: async () => {
          await projectBlocked;
          return { id: 'project-1', localFolderPath: os.homedir() };
        },
      } as any,
      {} as any,
      {} as any,
    );

    const valid = resolver.resolve('conversation-1', 'project-1');
    await expect(resolver.resolve('conversation-1', 'project-2')).rejects.toThrow('CONVERSATION_PROJECT_MISMATCH');
    releaseProject();
    expect(await valid).toBeNull();
  });
});
