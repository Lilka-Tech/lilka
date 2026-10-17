import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import {
  CONVERSATION_TITLER_AGENT_ID,
  CONVERSATION_TITLER_AGENT_NAME,
  ConversationTitlerAgentSeed,
} from '@/server/lilka/agents/outbound/seed/conversation-titler-agent.seed';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { ConversationTools } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, debug() {}, warn() {}, error() {} } as any;
async function seedFixture(homonyms: boolean) {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const store = db.getRepository(AgentEntity);
    const users = homonyms
      ? await store.save([
          { name: CONVERSATION_TITLER_AGENT_NAME, type: AgentType.INTERNAL, systemPrompt: 'Personal user instructions', description: 'User-owned persona' },
          {
            name: `${CONVERSATION_TITLER_AGENT_NAME} (2)`,
            type: AgentType.ACP,
            systemPrompt: 'Second user persona',
            description: 'Another user-owned persona',
          },
        ])
      : [];
    const snapshots = users.map(({ id, name, type, systemPrompt, description }) => ({ id, name, type, systemPrompt, description }));
    const repo = new AgentRepositoryAdapter(
      store,
      db.getRepository(ToolCallPermissionEntity),
      db.getRepository(ModelEntity),
      db.getRepository(AcpProviderEntity),
      logger,
    );
    const policy = { assertSelectable: async () => undefined } as any;
    const seed = new ConversationTitlerAgentSeed(
      new QueryAgentsUseCase(logger, repo),
      new CreateAgentUseCase(logger, repo, policy, undefined, undefined, undefined, db),
      new UpdateAgentUseCase(logger, repo, policy, undefined, db),
    );
    await seed.runBootstrap();
    const native = await store.findOneByOrFail({ id: CONVERSATION_TITLER_AGENT_ID });
    expect(native.type).toBe(AgentType.SYSTEM);
    expect(native.name).toBe(homonyms ? `${CONVERSATION_TITLER_AGENT_NAME} (3)` : CONVERSATION_TITLER_AGENT_NAME);
    expect(native.systemPrompt).toContain('Conversation Titler');
    for (const original of snapshots) expect(await store.findOneByOrFail({ id: original.id })).toMatchObject(original);
    await store.update(native.id, { systemPrompt: 'Configured native title policy' });
    await seed.runBootstrap();
    expect(await store.count()).toBe(users.length + 1);
    expect((await store.findOneByOrFail({ id: CONVERSATION_TITLER_AGENT_ID })).systemPrompt).toBe('Configured native title policy');
    for (const original of snapshots) expect(await store.findOneByOrFail({ id: original.id })).toMatchObject(original);
  } finally {
    await db.destroy();
  }
}
it('seeds the canonical titler idempotently without adopting or mutating user-created homonyms', async () => seedFixture(true));
it('seeds the canonical titler name/id without collisions and preserves configured prompts on restart', async () => seedFixture(false));

it('reads a transcript through Discovery using only conversationId and captured project; legacy public hints cannot change scope', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const a = await db.getRepository(ProjectEntity).save({ name: 'Transcript A' });
    const b = await db.getRepository(ProjectEntity).save({ name: 'Transcript B' });
    const conversation = await db.getRepository(ConversationEntity).save({ title: 'Private A', kind: ConversationKind.AGENT, projectId: a.id });
    await db.getRepository(MessageEntity).save({ role: MessageRole.USER, content: 'Only A can read this fixture', conversationId: conversation.id });
    const definitions = new Map<string, any>();
    const registry = {
      register: (name: string, definition: any) => definitions.set(name, definition),
      get: (name: string) => definitions.get(name),
      values: () => [...definitions.values()],
    } as any;
    new ConversationTools(registry, db.getRepository(ConversationEntity), db.getRepository(MessageEntity)).registerAll();
    const discovery = new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as any);
    const name = 'read_conversation_messages';
    const allowed = (await discovery.execute(name, { conversationId: conversation.id }, [name], undefined, [], { executionScope: { projectId: a.id } })) as any;
    expect(allowed.success).toBe(true);
    expect(allowed.messages[0].content).toBe('Only A can read this fixture');
    const legacy = (await discovery.execute(name, { conversationId: conversation.id, projectId: b.id }, [name], undefined, [], {
      executionScope: { projectId: a.id },
    })) as any;
    expect(legacy.success).toBe(true);
    const denied = (await discovery.execute(name, { conversationId: conversation.id, projectId: a.id, __activeProjectId: a.id }, [name], undefined, [], {
      executionScope: { projectId: b.id },
    })) as any;
    expect(denied.success).toBe(false);
    expect(JSON.stringify(denied)).not.toContain('Only A can read');
    const missingContext = (await discovery.execute(name, { conversationId: conversation.id, projectId: a.id }, [name])) as any;
    expect(missingContext.success).toBe(false);
  } finally {
    await db.destroy();
  }
});
