import { describe, expect, it, mock } from 'bun:test';
import { ConversationTargetScopeService } from '@/server/lilka/conversations/domain/services/conversation-target-scope.service';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';

const logger = { info() {}, warn() {}, debug() {}, error() {} } as never;
function fixture(type = 'acp') {
  const agents = new Map<string, object>([
    ['owned', { id: 'owned', type, scopeType: 'project', scopeProjectId: 'project-a' }],
    ['global', { id: 'global', type, scopeType: 'global', scopeProjectId: null }],
    ['broken', { id: 'broken', type, scopeType: 'project', scopeProjectId: null }],
  ]);
  const conversation = { id: 'conversation', kind: 'agent', targetId: 'owned', projectId: 'project-b' };
  const scope = new ConversationTargetScopeService(
    { findOne: async ({ where }: any) => agents.get(where.id) ?? null } as never,
    { findOne: async () => ({ id: 'agency', projectId: 'project-a' }) } as never,
    { findOne: async () => conversation } as never,
  );
  return { scope, agents, conversation };
}

describe('conversation target project boundary', () => {
  for (const type of ['internal', 'acp']) {
    it(`rejects a foreign ${type} agent before creating a conversation or worktree`, async () => {
      const { scope } = fixture(type);
      const createConversation = mock(async () => ({}));
      const resolveRequest = mock(async () => ({}));
      const currentSelection = mock(async () => null);
      const useCase = new CreateConversationUseCase(logger, { createConversation } as never, { resolveRequest, currentSelection } as never, scope);
      await expect(
        useCase.execute({ title: 'Foreign', kind: 'agent', targetId: 'owned', projectId: 'project-b', workspace: { mode: 'isolated' } } as never),
      ).rejects.toThrow('outro projeto');
      expect(createConversation).not.toHaveBeenCalled();
      expect(resolveRequest).not.toHaveBeenCalled();
      expect(currentSelection).not.toHaveBeenCalled();
    });

    it(`allows the owning project and global ${type} agents, but refuses missing ownership/context`, async () => {
      const { scope } = fixture(type);
      await scope.assertTarget({ targetId: 'owned', projectId: 'project-a' });
      await scope.assertTarget({ targetId: 'global', projectId: 'project-b' });
      await scope.assertTarget({ targetId: 'global' });
      await expect(scope.assertTarget({ targetId: 'owned' })).rejects.toThrow('outro projeto');
      await expect(scope.assertTarget({ targetId: 'broken', projectId: 'project-a' })).rejects.toThrow('sem proprietário');
      await expect(scope.assertTarget({ targetId: 'missing', projectId: 'project-a' })).rejects.toThrow('não encontrado');
    });

    it(`blocks a legacy foreign ${type} conversation before touching it or preparing execution`, async () => {
      const { agents, conversation } = fixture(type);
      const touch = mock(async () => conversation);
      const stream = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
        logger,
        fallbackContinuation: { createEmpty: () => ({}) },
        agentService: { queryAgentById: async () => agents.get('owned') },
        conversationService: { queryById: async () => conversation, touch },
      }) as GenerateConversationStreamUseCase;
      await expect(
        stream.execute({ conversationId: 'conversation', agentId: 'owned', userPrompt: 'Do not execute', projectId: 'project-b' } as never).next(),
      ).rejects.toThrow('outro projeto');
      expect(touch).not.toHaveBeenCalled();
      await expect(
        stream.execute({ conversationId: 'conversation', agentId: 'owned', userPrompt: 'Do not spoof', projectId: 'project-a' } as never).next(),
      ).rejects.toThrow('conversa pertence');
      expect(touch).not.toHaveBeenCalled();
    });
  }

  it('allows owned draft prewarm and global Home prewarm, requires persistence for acquisition, and rejects foreign drafts', async () => {
    const scope = new ConversationTargetScopeService(
      {
        findOne: async ({ where }: any) =>
          where.id === 'global'
            ? { id: 'global', scopeType: 'global', scopeProjectId: null }
            : { id: 'owned', scopeType: 'project', scopeProjectId: 'project-a' },
      } as never,
      {} as never,
      { findOne: async () => null } as never,
    );
    await scope.assertAgentPrewarm({ agentId: 'owned', conversationId: 'draft', projectId: 'project-a' });
    await scope.assertAgentPrewarm({ agentId: 'global', conversationId: 'home-draft', projectId: null });
    await expect(scope.assertAgentPrewarm({ agentId: 'owned', conversationId: 'home-draft', projectId: null })).rejects.toThrow('outro projeto');
    await expect(scope.assertAgentPrewarm({ agentId: 'owned', conversationId: 'draft', projectId: 'project-b' })).rejects.toThrow('outro projeto');
    await expect(scope.assertAgentExecution({ agentId: 'owned', conversationId: 'draft', projectId: 'project-a' })).rejects.toThrow('Conversa não encontrada');
  });

  it('validates agency ownership and target/project changes before update', async () => {
    const { scope, conversation } = fixture();
    await scope.assertTarget({ kind: 'agency', targetId: 'agency', projectId: 'project-a' });
    await expect(scope.assertTarget({ kind: 'agency', targetId: 'agency', projectId: 'project-b' })).rejects.toThrow('A line pertence a outro projeto.');
    const updateConversation = mock(async (_id: string, data: object) => data);
    const update = new UpdateConversationUseCase(
      logger,
      {
        findConversationMetadataById: async () => ({ ...conversation, projectId: 'project-a' }),
        findLatestMessageId: async () => null,
        updateConversation,
      } as never,
      scope,
      { list: () => [], append: () => [] } as never,
      { execute: async () => ({}) } as never,
    );
    await expect(update.execute({ id: 'conversation', projectId: 'project-b' } as never)).rejects.toThrow('outro projeto');
    expect(updateConversation).not.toHaveBeenCalled();
    await update.execute({ id: 'conversation', targetId: 'global', projectId: 'project-b' } as never);
    expect(updateConversation).toHaveBeenCalledTimes(1);
  });

  it('rejects ACP prewarm and acquisition before starting a process, including a spoofed project', async () => {
    const { scope } = fixture();
    const openConnection = mock(async () => ({}));
    const agentLookup = mock(async () => ({}));
    const warm = new AcpWarmSessionService({ openConnection } as never, { queryAgentById: agentLookup } as never, {} as never, {} as never, logger, scope);
    try {
      await expect(warm.ensure({ projectId: 'project-b', conversationId: 'conversation', agentId: 'owned' } as never)).rejects.toThrow('outro projeto');
      await expect(warm.ensure({ projectId: 'project-a', conversationId: 'conversation', agentId: 'owned' } as never)).rejects.toThrow('conversa pertence');
      await expect(warm.acquire('warm' as never, { projectId: 'project-b', conversationId: 'conversation', agentId: 'owned' } as never)).rejects.toThrow(
        'outro projeto',
      );
      expect(openConnection).not.toHaveBeenCalled();
      expect(agentLookup).not.toHaveBeenCalled();
    } finally {
      warm.onModuleDestroy();
    }
  });
});
