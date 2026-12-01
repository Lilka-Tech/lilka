import { describe, expect, it } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { AcpNativeDelegation } from '@/server/lilka/messages/outbound/adapters/acp-native-delegation';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

for (const provider of ['Cursor', 'Kiro'])
  describe(`${provider} ACP native message delivery`, () => {
    it('offers messaging only with a native grant and dispatches only an owned direct child', async () => {
      let granted = true;
      let child = { id: 'child', parentConversationId: 'parent', projectId: 'project', targetId: 'native' };
      const caller = { id: 'caller', scopeProjectId: 'project' };
      const native = { id: 'native', name: 'Native', scopeProjectId: 'project', executionSequence: [{ type: 'model', id: 'model' }] };
      const db = {
        getRepository: (entity: unknown) => ({
          findOneBy: async ({ id }: any) =>
            entity === ProjectEntity
              ? { ownerId: 'account' }
              : entity === ConversationEntity
                ? child
                : entity === AgentEntity
                  ? id === 'caller'
                    ? caller
                    : native
                  : null,
          findOne: async () => (entity === ModelEntity ? { provider: { name: 'fixture' } } : null),
        }),
      };
      const calls: unknown[] = [];
      const conversationMessage = {
        sourceConversationId: 'parent',
        sourceConversationTitle: provider,
        targetConversationId: 'child',
        targetConversationTitle: 'Worker',
        message: 'Hello',
      };
      const delegation = new AcpNativeDelegation(
        db as never,
        {} as never,
        { getOrCreateDefault: async () => ({ activeAccountId: 'account' }) } as never,
        caller as never,
        async () => (granted ? ([{ kind: 'advisor', advisorAgentId: 'native' }] as never) : []),
        undefined,
        undefined,
        {
          dispatch: async (args: any) => {
            calls.push(args);
            return { text: 'Reply', conversationMessage };
          },
        } as never,
      );
      const scope = { projectId: 'project', generationRunId: 'run', conversationId: 'parent', memoryPrincipal: 'account' };
      const tools = await delegation.tools(scope);
      const send = tools.message_subagent.execute!;
      expect(await send({ subagentId: 'child', message: 'Hello' } as never, {} as never)).toEqual({ text: 'Reply', conversationMessage });
      expect(calls).toHaveLength(1);
      child = { ...child, parentConversationId: 'other' };
      await expect(send({ subagentId: 'child', message: 'Hello' } as never, {} as never)).rejects.toThrow('ACP_SUBAGENT_NOT_AUTHORIZED');
      child = { ...child, parentConversationId: 'parent', targetId: 'ungranted' };
      await expect(send({ subagentId: 'child', message: 'Hello' } as never, {} as never)).rejects.toThrow('ACP_SUBAGENT_NOT_AUTHORIZED');
      expect(calls).toHaveLength(1);
      child = { ...child, targetId: 'native' };
      granted = false;
      await expect(send({ subagentId: 'child', message: 'Hello' } as never, {} as never)).rejects.toThrow('ACP_DELEGATION_NOT_GRANTED');
      expect(calls).toHaveLength(1);
      expect((await delegation.tools(scope)).message_subagent).toBeUndefined();
    });
  });
