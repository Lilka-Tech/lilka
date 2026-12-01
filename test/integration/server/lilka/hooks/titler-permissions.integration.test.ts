import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRepositoryAdapter } from '@/server/lilka/agents/capabilities/outbound/adapters/tool-call-permission.repository.adapter';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ConversationTools } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const log = { info() {}, debug() {}, warn() {}, error() {} } as any;
it('bootstraps native Titler grants idempotently and executes its real read/title tools through Discovery with SQLite readback', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const definitions = new Map<string, any>();
    const registry = {
      register: (name: string, value: any) => definitions.set(name, value),
      get: (name: string) => definitions.get(name),
      values: () => [...definitions.values()],
    } as any;
    new ConversationTools(registry, db.getRepository(ConversationEntity), db.getRepository(MessageEntity)).registerAll();
    const agents = db.getRepository(AgentEntity);
    const tools = db.getRepository(ToolEntity);
    const permissions = db.getRepository(ToolCallPermissionEntity);
    await agents.save({ id: CONVERSATION_TITLER_AGENT_ID, name: 'Native title helper', type: AgentType.SYSTEM });
    await agents.save({ id: randomUUID() as any, name: 'Conversation Titler', type: AgentType.SYSTEM });
    for (const definition of definitions.values())
      await tools.save({
        name: definition.name,
        description: definition.description,
        parametersSchema: definition.parametersSchema,
        source: 'builtin',
        kind: 'builtin',
      });
    const give = new GiveToolCallPermissionUseCase(
      log,
      new ToolCallPermissionRepositoryAdapter(permissions, log),
      agents,
      db.getRepository(SkillEntity),
      new CapabilityPermissionPolicyService({ findById: (id: string) => tools.findOneBy({ id }) } as any, registry),
    );
    const seed = new WorkspaceToolsPermissionsSeed(
      { execute: () => agents.find({ relations: { toolCallPermissions: { tool: true } } }) } as any,
      permissions,
      give,
      { execute: ({ name }: any) => tools.find({ where: { name } }) } as any,
      registry,
    );
    await seed.seedPermissions();
    await seed.seedPermissions();
    const granted = await permissions.find({ where: { agentId: CONVERSATION_TITLER_AGENT_ID }, relations: { tool: true } });
    const names = granted.map((permission) => permission.tool!.name).sort();
    expect(names).toEqual(['read_conversation_messages', 'update_conversation_title']);
    expect(await permissions.count()).toBe(2);
    const project = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: project, name: 'Titler tool project' });
    const conversation = await db
      .getRepository(ConversationEntity)
      .save({ title: 'Initial title', kind: ConversationKind.AGENT, targetId: CONVERSATION_TITLER_AGENT_ID, projectId: project });
    await db.getRepository(MessageEntity).save({ role: MessageRole.USER, content: 'Investigate Lilka context contracts', conversationId: conversation.id });
    const discovery = new ToolDiscoveryService(log, registry, new WorkspaceToolDispatcher(log, registry), {} as any);
    const context = { executionScope: { projectId: project, agentId: CONVERSATION_TITLER_AGENT_ID, conversationId: conversation.id } };
    const messages = await discovery.execute(
      'read_conversation_messages',
      { projectId: project, conversationId: conversation.id },
      names,
      undefined,
      [],
      context,
    );
    expect(JSON.stringify(messages)).toContain('Investigate Lilka context contracts');
    expect(
      await discovery.execute(
        'update_conversation_title',
        { conversationId: conversation.id, title: 'Lilka context contracts' },
        names,
        undefined,
        [],
        context,
      ),
    ).toMatchObject({ success: true, action: 'title-updated' });
    expect((await db.getRepository(ConversationEntity).findOneByOrFail({ id: conversation.id })).title).toBe('Lilka context contracts');
    expect(await discovery.execute('rename_current_conversation', { title: 'Not granted' }, names, undefined, [], context)).toMatchObject({
      error: expect.stringContaining('Permission denied'),
    });
  } finally {
    await db.destroy();
  }
});
