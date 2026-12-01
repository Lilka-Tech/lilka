import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { PersistedSubagentService } from '@/server/lilka/messages/domain/services/persisted-subagent.service';
import { SubagentDeliveryService } from '@/server/lilka/messages/domain/services/subagent-delivery.service';
import { SubagentMessageDispatcherService } from '@/server/lilka/messages/domain/services/subagent-message-dispatcher.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
});
const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
async function fixture() {
  const db = await createLilkaSqliteDataSource().initialize();
  databases.push(db);
  const account = randomUUID() as UUID;
  let active = account;
  const settings = { getOrCreateDefault: async () => ({ id: account, activeAccountId: active }) } as never;
  const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger);
  const service = new PersistedSubagentService(db, settings, messages);
  const project = await db.getRepository(ProjectEntity).save({ name: 'Persisted subagent test', ownerId: account });
  const other = await db.getRepository(ProjectEntity).save({ name: 'Other project', ownerId: account });
  const provider = await db.getRepository(ProviderEntity).save({ name: 'fixture-native', baseUrl: 'http://127.0.0.1:1' });
  const model = await db
    .getRepository(ModelEntity)
    .save({ name: 'fixture-native-model', providerId: provider.id, supportsTools: true, supportsStreaming: true });
  const parentAgent = await db.getRepository(AgentEntity).save({
    name: 'Parent native agent',
    type: AgentType.INTERNAL,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    systemPrompt: 'Original parent instructions',
    model,
    executionSequence: [{ type: 'model', id: model.id }],
    fallbackModelIds: [model.id],
    acpCommand: 'must-not-copy',
    acpEnv: '{"synthetic":"private"}',
  });
  const tool = await db
    .getRepository(ToolEntity)
    .save({ name: 'fixture_read', description: 'Synthetic permission', source: 'test', kind: 'builtin', parametersSchema: { type: 'object' } });
  parentAgent.toolCallPermissions = await db
    .getRepository(ToolCallPermissionEntity)
    .save([{ agentId: parentAgent.id, kind: ToolCallPermissionKind.TOOL, toolId: tool.id }]);
  const parent = await db
    .getRepository(ConversationEntity)
    .save({ title: 'Parent chat', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: project.id as UUID, targetId: parentAgent.id });
  return {
    db,
    account,
    project,
    other,
    model,
    parentAgent,
    parent,
    messages,
    service,
    setPrincipal: (id: UUID) => {
      active = id;
    },
  };
}

describe('PersistedSubagentService SQLite integration', () => {
  it('keeps the requested name and durable delivery identities for an inline child even when inference fails', async () => {
    const f = await fixture();
    const deliveries = new SubagentDeliveryService(f.db, { getOrCreateDefault: async () => ({ id: f.account, activeAccountId: f.account }) } as never);
    const service = new PersistedSubagentService(
      f.db,
      { getOrCreateDefault: async () => ({ id: f.account, activeAccountId: f.account }) } as never,
      f.messages,
      deliveries,
    );
    const handle = await service.beginInline({
      parentConversationId: f.parent.id,
      parentAgent: f.parentAgent,
      model: f.model,
      title: '  Revisor de contratos  ',
      prompt: 'Validate the contract',
      systemPrompt: 'Review the contract',
      accountUserId: f.account,
    });
    expect(handle.agent.name).toBe('Revisor de contratos');
    expect(handle.conversationMessage.targetConversationTitle).toBe('Revisor de contratos');
    expect(handle.receipt).toMatchObject({
      deliveryStatus: 'received',
      executionStatus: 'processing',
      messageId: handle.userMessageId,
      generationRunId: handle.generationRunId,
    });
    const result = await service.finishInline(handle, { text: '', error: 'Provider disconnected' });
    expect(result).toMatchObject({ deliveryStatus: 'received', executionStatus: 'failed', receiptId: handle.generationRunId });
    const source = await f.messages.findById(handle.receipt!.sourceMessageId as UUID);
    expect(source.contextExcluded).toBe(true);
    expect(source.providerMetadata?.subagentDeliveryReceipt).toMatchObject({
      deliveryStatus: 'received',
      executionStatus: 'failed',
      messageId: handle.userMessageId,
    });
    const before = await f.db.getRepository(ConversationEntity).count();
    for (const name of [' ', 'a'.repeat(121), 'Invalid\nname']) {
      await expect(
        service.beginInline({
          parentConversationId: f.parent.id,
          parentAgent: f.parentAgent,
          model: f.model,
          title: name,
          prompt: 'Ignored',
          systemPrompt: 'Ignored',
          accountUserId: f.account,
        }),
      ).rejects.toThrow('SUBAGENT_NAME_INVALID');
    }
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(before);
  });
  it('reuses a deterministic child identity and refuses conflicts, cross-project targets and changed principals', async () => {
    const f = await fixture();
    const id = randomUUID() as UUID;
    const input = { parentConversationId: f.parent.id, targetAgentId: f.parentAgent.id, accountUserId: f.account, subagentId: id, title: 'Worker' };
    const first = await f.service.create(input);
    const replay = await f.service.create(input);
    expect(replay.id).toBe(first.id);
    expect(await f.db.getRepository(ConversationEntity).count({ where: { parentConversationId: f.parent.id } })).toBe(1);
    expect(first).toMatchObject({
      title: 'Worker',
      parentConversationId: f.parent.id,
      projectId: f.project.id,
      targetId: f.parentAgent.id,
      parentHistoryAccess: false,
    });
    const otherParent = await f.db.getRepository(ConversationEntity).save({ ...f.parent, id: randomUUID() as UUID });
    await expect(f.service.create({ ...input, parentConversationId: otherParent.id })).rejects.toThrow('SUBAGENT_IDENTITY_CONFLICT');
    const otherAgent = await f.db.getRepository(AgentEntity).save({ name: 'Other scope', scopeType: AgentScopeType.PROJECT, scopeProjectId: f.other.id });
    await expect(f.service.create({ ...input, targetAgentId: otherAgent.id, subagentId: randomUUID() as UUID })).rejects.toThrow(
      'SUBAGENT_TARGET_PROJECT_MISMATCH',
    );
    f.setPrincipal(randomUUID() as UUID);
    await expect(f.service.create(input)).rejects.toThrow('SUBAGENT_PRINCIPAL_CHANGED');
    await expect(f.service.create({ ...input, accountUserId: undefined })).rejects.toThrow('SUBAGENT_PROJECT_NOT_OWNED');
  });

  it('clones the selected native model, system prompt and grants without mutating the parent', async () => {
    const f = await fixture();
    const before = await f.db.getRepository(AgentEntity).findOneByOrFail({ id: f.parentAgent.id });
    const handle = await f.service.beginInline({
      parentConversationId: f.parent.id,
      parentAgent: f.parentAgent,
      model: f.model,
      prompt: 'Investigate locally',
      systemPrompt: 'Worker instructions',
      accountUserId: f.account,
      title: 'Worker',
    });
    const childAgent = await f.db.getRepository(AgentEntity).findOneOrFail({ where: { id: handle.agent.id }, relations: ['model', 'toolCallPermissions'] });
    expect(childAgent.id).not.toBe(f.parentAgent.id);
    expect(childAgent).toMatchObject({
      name: 'Worker',
      type: AgentType.INTERNAL,
      systemPrompt: 'Worker instructions',
      scopeProjectId: f.project.id,
      executionSequence: [{ type: 'model', id: f.model.id }],
      fallbackModelIds: [],
      fallbackAcpProviderIds: [],
      acpCommand: null,
      acpEnv: null,
    });
    expect(childAgent.model?.id).toBe(f.model.id);
    expect(childAgent.toolCallPermissions).toHaveLength(1);
    expect(childAgent.toolCallPermissions?.[0]).toMatchObject({
      agentId: childAgent.id,
      kind: ToolCallPermissionKind.TOOL,
      toolId: f.parentAgent.toolCallPermissions![0].toolId,
    });
    expect(childAgent.toolCallPermissions![0].id).not.toBe(f.parentAgent.toolCallPermissions![0].id);
    expect(await f.db.getRepository(AgentEntity).findOneByOrFail({ id: f.parentAgent.id })).toEqual(before);
    const user = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: handle.userMessageId });
    expect(user).toMatchObject({
      role: 'user',
      conversationId: handle.conversationId,
      actorUserId: f.account,
      generationRunId: handle.generationRunId,
      providerMetadata: { conversationMessage: handle.conversationMessage },
    });
    expect(user.content).toEqual([{ type: 'text', text: 'Investigate locally' }]);
    await expect(
      f.service.beginInline({
        parentConversationId: f.parent.id,
        parentAgent: { ...f.parentAgent, id: randomUUID() as UUID },
        model: f.model,
        prompt: 'bad',
        systemPrompt: 'bad',
      }),
    ).rejects.toThrow('SUBAGENT_CALLER_MISMATCH');
  });

  it('rolls back the child agent, grants and conversation when the initial user message cannot be saved', async () => {
    const f = await fixture();
    const before = {
      agents: await f.db.getRepository(AgentEntity).count(),
      conversations: await f.db.getRepository(ConversationEntity).count(),
      messages: await f.db.getRepository(MessageEntity).count(),
      permissions: await f.db.getRepository(ToolCallPermissionEntity).count(),
    };
    await f.db.query(`CREATE TRIGGER fail_subagent_initial_message BEFORE INSERT ON message_entity
      WHEN NEW.content LIKE '%ROLLBACK_SUBAGENT_INITIAL_MESSAGE%'
      BEGIN SELECT RAISE(ABORT, 'SYNTHETIC_MESSAGE_INSERT_FAILURE'); END`);
    await expect(
      f.service.beginInline({
        parentConversationId: f.parent.id,
        parentAgent: f.parentAgent,
        model: f.model,
        prompt: 'ROLLBACK_SUBAGENT_INITIAL_MESSAGE',
        systemPrompt: 'Worker',
        accountUserId: f.account,
      }),
    ).rejects.toThrow('SYNTHETIC_MESSAGE_INSERT_FAILURE');
    expect(await f.db.getRepository(AgentEntity).count()).toBe(before.agents);
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(before.conversations);
    expect(await f.db.getRepository(MessageEntity).count()).toBe(before.messages);
    expect(await f.db.getRepository(ToolCallPermissionEntity).count()).toBe(before.permissions);
  });

  it('persists the assistant and supports a follow-up on the same child through the dispatcher', async () => {
    const f = await fixture();
    const handle = await f.service.beginInline({
      parentConversationId: f.parent.id,
      parentAgent: f.parentAgent,
      model: f.model,
      prompt: 'First request',
      systemPrompt: 'Worker',
      accountUserId: f.account,
    });
    const result = await f.service.finishInline(handle, { text: 'First answer', finishReason: 'stop' });
    expect(result).toMatchObject({
      subagentId: handle.conversationId,
      conversationId: handle.conversationId,
      conversationMessage: { sourceConversationId: f.parent.id },
    });
    const generation = {
      // biome-ignore lint/correctness/useYield: fixture throws before producing a chunk.
      execute: async function* (input: any) {
        const user = await f.messages.createUserConversationMessage(
          input.conversationId,
          [{ type: 'text', text: input.userPrompt }],
          f.account,
          input.generationRunId,
        );
        await f.messages.updateMessage(user.id, { providerMetadata: { conversationMessage: input.conversationMessage } });
        await f.messages.createAssistantConversationMessage(
          input.conversationId,
          { text: 'Follow-up answer', finishReason: 'stop', streamParts: [] },
          f.account,
          input.generationRunId,
        );
        return 'Follow-up answer';
      },
    };
    const dispatcher = new SubagentMessageDispatcherService(
      logger,
      { queryById: (id: UUID) => f.db.getRepository(ConversationEntity).findOneByOrFail({ id }) } as never,
      {} as never,
      undefined,
      generation as never,
    );
    const reply = await dispatcher.dispatch({
      callerConversationId: f.parent.id,
      subagentId: handle.conversationId,
      message: 'Follow-up request',
      accountUserId: f.account,
    });
    expect(reply.text).toBe('Follow-up answer');
    expect(reply.conversationMessage?.targetConversationId).toBe(handle.conversationId);
    const rows = await f.db.getRepository(MessageEntity).find({ where: { conversationId: handle.conversationId }, order: { createdAt: 'ASC' } });
    expect(rows).toHaveLength(4);
    expect(rows.filter((row) => row.role === 'assistant').map((row) => row.content)).toEqual(['First answer', 'Follow-up answer']);
  });

  it('keeps partial error output and persists failure lifecycle and team receipts', async () => {
    const f = await fixture();
    const handle = await f.service.beginInline({
      parentConversationId: f.parent.id,
      parentAgent: f.parentAgent,
      model: f.model,
      prompt: 'Partial work',
      systemPrompt: 'Worker',
      accountUserId: f.account,
    });
    const member = { subagentId: randomUUID(), conversationMessage: { ...handle.conversationMessage, message: 'Member prompt' } };
    const result = await f.service.finishInline(handle, { text: 'Partial answer', results: [member] as never }, new Error('synthetic failure'));
    expect(result.error).toBe('synthetic failure');
    const assistant = (await f.db.getRepository(MessageEntity).find({ where: { conversationId: handle.conversationId, role: 'assistant' as never } }))[0];
    expect(assistant).toMatchObject({ content: 'Partial answer', finishReason: 'error', lifecycleStatus: 'failed' });
    expect(assistant.streamParts?.[1]).toMatchObject({ type: 'tool-result', output: { results: [member] } });
  });

  it('records cancellation even when the worker returns only the cancelled boolean', async () => {
    const f = await fixture();
    const handle = await f.service.beginInline({
      parentConversationId: f.parent.id,
      parentAgent: f.parentAgent,
      model: f.model,
      prompt: 'Cancel',
      systemPrompt: 'Worker',
      accountUserId: f.account,
    });
    await f.service.finishInline(handle, { text: 'Partial', cancelled: true });
    const assistant = (await f.db.getRepository(MessageEntity).find({ where: { conversationId: handle.conversationId, role: 'assistant' as never } }))[0];
    expect(assistant.lifecycleStatus).toBe('cancelled');
    expect(assistant.finishReason).toBe('error');
  });
});
