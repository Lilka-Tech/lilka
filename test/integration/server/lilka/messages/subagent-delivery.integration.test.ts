import 'reflect-metadata';
import { afterEach, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { SubagentDeliveryService } from '@/server/lilka/messages/domain/services/subagent-delivery.service';
import { SubagentMessageDispatcherService } from '@/server/lilka/messages/domain/services/subagent-message-dispatcher.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { SubagentDeliveryReceipt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const databases: DataSource[] = [];
const folders: string[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});
const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
async function fixture() {
  const folder = mkdtempSync(join(tmpdir(), 'lilka-delivery-test-'));
  folders.push(folder);
  const path = join(folder, 'receipt.sqlite');
  const open = async () => {
    const db = await new DataSource({ type: 'sqlite', database: path, entities: [LILKA_SQLITE_ENTITIES], synchronize: true }).initialize();
    databases.push(db);
    return db;
  };
  const db = await open();
  const account = randomUUID() as UUID;
  const settings = { getOrCreateDefault: async () => ({ id: account, activeAccountId: account, activeAccountName: 'Delivery tester' }) } as never;
  const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger);
  const service = new SubagentDeliveryService(db, settings);
  const project = await db.getRepository(ProjectEntity).save({ name: 'Delivery fixture', ownerId: account });
  const agent = await db.getRepository(AgentEntity).save({ name: 'Fixture assistant', scopeProjectId: project.id });
  const parent = await db
    .getRepository(ConversationEntity)
    .save({ title: 'Parent chat', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: project.id, targetId: agent.id });
  const child = await db.getRepository(ConversationEntity).save({
    title: 'Worker chat',
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    projectId: project.id,
    targetId: agent.id,
    parentConversationId: parent.id,
  });
  const sibling = await db.getRepository(ConversationEntity).save({ ...child, id: randomUUID() as UUID, title: 'Sibling chat' });
  const run = randomUUID() as UUID;
  const prompt = 'Check the contract once.';
  const provenance = {
    sourceConversationId: parent.id,
    sourceConversationTitle: parent.title,
    targetConversationId: child.id,
    targetConversationTitle: child.title,
    message: prompt,
  };
  const user = await messages.createUserConversationMessage(child.id, [{ type: 'text', text: prompt }], account, run);
  await messages.updateMessage(user.id, { providerMetadata: { conversationMessage: provenance } });
  const scope = { callerConversationId: parent.id, subagentId: child.id, accountUserId: account };
  const input = { ...scope, messageId: user.id, generationRunId: run, conversationMessage: provenance };
  return { db, open, account, settings, messages, service, parent, child, sibling, run, user, scope, input, provenance };
}

it('accepts only a persisted user in the owned direct child and creates exactly one context-excluded source receipt', async () => {
  const f = await fixture();
  const [receipt, replay] = await Promise.all([f.service.accept(f.input), f.service.accept(f.input)]);
  expect(replay).toEqual(receipt);
  expect(receipt).toMatchObject({
    messageId: f.user.id,
    generationRunId: f.run,
    receiptId: f.run,
    deliveryStatus: 'received',
    executionStatus: 'processing',
    conversationMessage: f.provenance,
  });
  const source = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: receipt.sourceMessageId as UUID });
  expect(source).toMatchObject({
    conversationId: f.parent.id,
    role: 'assistant',
    contextExcluded: true,
    contextExclusionReason: 'subagent_delivery_receipt',
    providerMetadata: { subagentDeliveryReceipt: receipt },
  });
  expect(source.streamParts?.find((part) => part.type === 'tool-result')).toMatchObject({
    output: { durableReceipt: true, messageId: f.user.id, deliveryStatus: 'received' },
  });
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.parent.id } })).toBe(1);
  await expect(f.service.accept({ ...f.input, messageId: randomUUID() as UUID })).rejects.toThrow();
  await expect(f.service.accept({ ...f.input, generationRunId: randomUUID() as UUID })).rejects.toThrow();
  await expect(f.service.accept({ ...f.input, callerConversationId: f.sibling.id })).rejects.toThrow();
  await expect(f.service.accept({ ...f.input, accountUserId: randomUUID() as UUID })).rejects.toThrow();
  const assistant = await f.messages.createAssistantConversationMessage(f.child.id, { text: 'Not a user', streamParts: [] }, f.account, f.run);
  await expect(f.service.accept({ ...f.input, messageId: assistant.id })).rejects.toThrow();
});

it('rejects forged provenance and persisted messages from another actor or sibling', async () => {
  const f = await fixture();
  for (const change of [{ sourceConversationId: f.sibling.id }, { targetConversationId: f.sibling.id }, { message: 'A different unpersisted request' }]) {
    await expect(f.service.accept({ ...f.input, conversationMessage: { ...f.provenance, ...change } })).rejects.toThrow();
  }
  const siblingUser = await f.messages.createUserConversationMessage(f.sibling.id, [{ type: 'text', text: f.provenance.message }], f.account, f.run);
  await expect(f.service.accept({ ...f.input, messageId: siblingUser.id })).rejects.toThrow();
  await f.db.getRepository(MessageEntity).update(f.user.id, { actorUserId: randomUUID() as UUID });
  await expect(f.service.accept(f.input)).rejects.toThrow();
});

it('retains delivered source cards when execution completes, fails or is cancelled', async () => {
  for (const status of ['completed', 'failed', 'cancelled'] as const) {
    const f = await fixture();
    const receipt = await f.service.accept(f.input);
    const updated = await f.service.finish(receipt, {
      text: status === 'completed' ? 'Contract checked.' : 'Partial child output',
      ...(status === 'failed' ? { error: 'Provider failed after accepting' } : {}),
      ...(status === 'cancelled' ? { cancelled: true } : {}),
    });
    expect(updated.executionStatus).toBe(status);
    expect(updated.deliveryStatus).toBe('received');
    expect(updated.sourceMessageId).toBe(receipt.sourceMessageId);
    const source = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: receipt.sourceMessageId as UUID });
    expect(source.contextExcluded).toBe(true);
    expect(source.providerMetadata?.subagentDeliveryReceipt).toEqual(updated);
    expect(source.streamParts?.find((part) => part.type === 'tool-result')).toMatchObject({
      output: { durableReceipt: true, deliveryStatus: 'received', executionStatus: status, conversationMessage: f.provenance },
    });
    const target = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: f.user.id });
    expect(target.providerMetadata?.subagentDelivery).toEqual(updated);
  }
});

it('reconciles terminal execution from persisted child output after reopening SQLite and enforces inspection scope', async () => {
  for (const status of ['completed', 'failed', 'cancelled'] as const) {
    const f = await fixture();
    const receipt = await f.service.accept(f.input);
    const assistant = await f.messages.createAssistantConversationMessage(
      f.child.id,
      { text: 'Recovered response', streamParts: [], finishReason: 'stop' },
      f.account,
      f.run,
    );
    if (status !== 'completed') await f.db.getRepository(MessageEntity).update(assistant.id, { lifecycleStatus: status });
    await f.db.destroy();
    const reopened = await f.open();
    const service = new SubagentDeliveryService(reopened, f.settings);
    const inspected = await service.inspect({ ...f.scope, receiptId: receipt.receiptId });
    expect(inspected).toMatchObject({
      deliveryStatus: 'received',
      executionStatus: status,
      text: 'Recovered response',
      sourceMessageId: receipt.sourceMessageId,
    });
    expect(
      (await reopened.getRepository(MessageEntity).findOneByOrFail({ id: receipt.sourceMessageId as UUID })).providerMetadata?.subagentDeliveryReceipt,
    ).toEqual(inspected);
    await expect(service.inspect({ ...f.scope, callerConversationId: f.sibling.id, receiptId: receipt.receiptId })).rejects.toThrow();
    await expect(service.inspect({ ...f.scope, subagentId: f.sibling.id, receiptId: receipt.receiptId })).rejects.toThrow();
    await expect(service.inspect({ ...f.scope, accountUserId: randomUUID() as UUID, receiptId: receipt.receiptId })).rejects.toThrow();
  }
});

it('returns a persisted processing receipt after bounded wait, then stores the known background failure without resending', async () => {
  const f = await fixture();
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let accepted!: () => void;
  const persisted = new Promise<void>((resolve) => {
    accepted = resolve;
  });
  let generatedUsers = 0;
  const generation = {
    // biome-ignore lint/correctness/useYield: Recovery fixture persists a terminal attempt without stream chunks.
    execute: async function* (input: any) {
      const user = await f.messages.createUserConversationMessage(
        input.conversationId,
        [{ type: 'text', text: input.userPrompt }],
        f.account,
        input.generationRunId,
      );
      generatedUsers += 1;
      await f.messages.updateMessage(user.id, { providerMetadata: { conversationMessage: input.conversationMessage } });
      await input.onUserMessagePersisted({ messageId: user.id, generationRunId: input.generationRunId });
      accepted();
      yield { type: 'text-delta', text: '' };
      await blocked;
      throw new Error('Synthetic provider failure after delivery');
    },
  };
  const dispatcher = new SubagentMessageDispatcherService(
    logger,
    { queryById: (id: UUID) => f.db.getRepository(ConversationEntity).findOneByOrFail({ id }) } as never,
    { get: () => undefined } as never,
    undefined,
    generation as never,
    f.service,
  );
  // SQLite acceptance must complete before the bounded response wait can acknowledge it.
  const operation = dispatcher.dispatch({ ...f.scope, message: 'Follow up once.', maxWaitMs: 500 });
  await persisted;
  let receipt: Partial<SubagentDeliveryReceipt>;
  try {
    receipt = await operation;
  } finally {
    release();
  }
  expect(receipt).toMatchObject({ deliveryStatus: 'received', executionStatus: 'processing' });
  expect(generatedUsers).toBe(1);
  let inspected: SubagentDeliveryReceipt | undefined;
  for (let attempt = 0; attempt < 100; attempt++) {
    inspected = await f.service.inspect({ ...f.scope, receiptId: receipt.receiptId! });
    if (inspected.executionStatus === 'failed') break;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  expect(inspected).toMatchObject({ executionStatus: 'failed', deliveryStatus: 'received', error: 'Synthetic provider failure after delivery' });
  expect(generatedUsers).toBe(1);
});

it('keeps the first terminal state and stored provenance when finish is repeated with a forged caller payload', async () => {
  const f = await fixture();
  const receipt = await f.service.accept(f.input);
  const completed = await f.service.finish(
    { ...receipt, conversationMessage: { ...receipt.conversationMessage, sourceConversationId: f.sibling.id, message: 'Forged payload' } },
    { text: 'Actual completed response' },
  );
  expect(completed.conversationMessage).toEqual(f.provenance);
  const repeated = await f.service.finish(receipt, { text: 'Late stale failure', error: 'Must not replace terminal receipt' });
  expect(repeated).toEqual(completed);
});

it('rejects a foreign project family even if the target user actor matches the current principal', async () => {
  const f = await fixture();
  const foreign = await f.db.getRepository(ProjectEntity).save({ name: 'Foreign project', ownerId: randomUUID() as UUID });
  const parent = await f.db.getRepository(ConversationEntity).save({ ...f.parent, id: randomUUID() as UUID, projectId: foreign.id });
  const child = await f.db
    .getRepository(ConversationEntity)
    .save({ ...f.child, id: randomUUID() as UUID, projectId: foreign.id, parentConversationId: parent.id });
  const user = await f.messages.createUserConversationMessage(child.id, [{ type: 'text', text: f.provenance.message }], f.account, f.run);
  const conversationMessage = { ...f.provenance, sourceConversationId: parent.id, targetConversationId: child.id };
  await f.messages.updateMessage(user.id, { providerMetadata: { conversationMessage } });
  await expect(
    f.service.accept({ ...f.input, callerConversationId: parent.id, subagentId: child.id, messageId: user.id, conversationMessage }),
  ).rejects.toThrow('SUBAGENT_PROJECT_NOT_OWNED');
});

it('never claims receipt when the total wait expires before any target user message was persisted', async () => {
  const f = await fixture();
  let release!: () => void;
  let ended!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const finished = new Promise<void>((resolve) => {
    ended = resolve;
  });
  const generation = {
    execute: async function* () {
      try {
        await blocked;
        yield { type: 'text-delta', text: '' };
        throw new Error('No message was accepted');
      } finally {
        ended();
      }
    },
  };
  const dispatcher = new SubagentMessageDispatcherService(
    logger,
    { queryById: (id: UUID) => f.db.getRepository(ConversationEntity).findOneByOrFail({ id }) } as never,
    { get: () => undefined } as never,
    undefined,
    generation as never,
    f.service,
  );
  try {
    await expect(dispatcher.dispatch({ ...f.scope, message: 'Unconfirmed request', maxWaitMs: 1 })).rejects.toThrow('SUBAGENT_DELIVERY_NOT_CONFIRMED');
    expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.parent.id } })).toBe(0);
  } finally {
    release();
    await finished;
  }
});

async function operationFixture() {
  const f = await fixture();
  const { ToolCallPermissionEntity } = await import('@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity');
  await f.db.getRepository(ToolCallPermissionEntity).save({ agentId: f.parent.targetId!, kind: 'advisor' as never, advisorAgentId: f.child.targetId! });
  await f.db.getRepository(MessageEntity).delete(f.user.id);
  return { ...f, operation: { ...f.scope, operationId: 'turn-one:follow-contract', message: f.provenance.message } };
}

it('claims a logical send with atomic USER and receipt and replays across concurrency and restart', async () => {
  const f = await operationFixture();
  const claims = await Promise.all([f.service.claimOperation(f.operation), f.service.claimOperation(f.operation)]);
  const incoming = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: claims[0].receipt!.messageId as UUID });
  expect(incoming).toMatchObject({ actorUserId: f.account, authorName: 'Delivery tester' });
  expect(claims.map((claim) => claim.mode).sort()).toEqual(['execute', 'in_flight']);
  const first = claims.find((claim) => claim.mode === 'execute')!;
  expect(first.receipt?.messageId).toBe(claims[1].receipt?.messageId);
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.child.id, role: MessageRole.USER } })).toBe(1);
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.parent.id } })).toBe(1);
  await f.service.finish(first.receipt!, { text: 'Finished' });
  (f.settings as any).getOrCreateDefault = async () => ({ id: f.account, activeAccountId: f.account, activeAccountName: 'Renamed account' });
  const db2 = await f.open();
  const restarted = new SubagentDeliveryService(db2, f.settings);
  const replay = await restarted.claimOperation(f.operation);
  expect(replay.mode).toBe('replay');
  expect(replay.receipt?.text).toBe('Finished');
  expect(replay.receipt?.receiptId).toBe(first.receiptId);
  expect((await db2.getRepository(MessageEntity).findOneByOrFail({ id: incoming.id })).authorName).toBe('Delivery tester');
  await expect(restarted.claimOperation({ ...f.operation, message: 'Changed payload' })).rejects.toThrow('SUBAGENT_OPERATION_PAYLOAD_CONFLICT');
  const newIntent = await restarted.claimOperation({ ...f.operation, operationId: 'turn-two:same-text' });
  expect(newIntent.mode).toBe('execute');
  expect(newIntent.receiptId).not.toBe(first.receiptId);
  expect((await db2.getRepository(MessageEntity).findOneByOrFail({ id: newIntent.receipt!.messageId as UUID })).authorName).toBe('Renamed account');
  expect(await db2.getRepository(MessageEntity).count({ where: { conversationId: f.child.id, role: MessageRole.USER } })).toBe(2);
});

it('retries only terminal inference with one USER/source receipt and durable failed attempt history', async () => {
  const f = await operationFixture();
  const first = await f.service.claimOperation(f.operation);
  const failed = await f.messages.createAssistantConversationMessage(
    f.child.id,
    { text: 'Partial answer', streamParts: [], finishReason: 'error' },
    f.account,
    first.generationRunId,
  );
  await f.messages.updateMessage(failed.id, { lifecycleStatus: 'failed' });
  await f.service.finish(first.receipt!, { text: 'Partial answer', error: 'Provider reset' });
  expect((await f.service.claimOperation(f.operation)).mode).toBe('replay');
  const retries = await Promise.all([
    f.service.claimOperation({ ...f.operation, retryFailed: true }),
    f.service.claimOperation({ ...f.operation, retryFailed: true }),
  ]);
  expect(retries.map((claim) => claim.mode).sort()).toEqual(['in_flight', 'retry']);
  const retry = retries.find((claim) => claim.mode === 'retry')!;
  expect(retry.receipt).toMatchObject({
    receiptId: first.receiptId,
    messageId: first.receipt!.messageId,
    sourceMessageId: first.receipt!.sourceMessageId,
    attempt: 2,
    executionStatus: 'processing',
    attemptHistory: [{ generationRunId: first.generationRunId, executionStatus: 'failed', text: 'Partial answer', error: 'Provider reset' }],
  });
  expect(retry.generationRunId).not.toBe(first.generationRunId);
  await f.service.finish(first.receipt!, { text: 'Stale attempt cannot replace retry' });
  expect((await f.service.inspect({ ...f.scope, receiptId: first.receiptId })).generationRunId).toBe(retry.generationRunId);
  await f.messages.createAssistantConversationMessage(f.child.id, { text: 'Recovered answer', streamParts: [] }, f.account, retry.generationRunId);
  const recovered = await f.service.finish(retry.receipt!, { text: 'Recovered answer' });
  expect(recovered.executionStatus).toBe('completed');
  expect(recovered.attemptHistory).toHaveLength(1);
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.child.id, role: MessageRole.USER } })).toBe(1);
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.parent.id } })).toBe(1);
  expect(await f.db.getRepository(MessageEntity).findOneBy({ id: failed.id })).not.toBeNull();
});

it('blocks retry after any possible tool effect and revalidates revoked grants on replay', async () => {
  const f = await operationFixture();
  const claim = await f.service.claimOperation(f.operation);
  const failed = await f.messages.createAssistantConversationMessage(
    f.child.id,
    { text: '', streamParts: [{ type: 'tool-call', toolName: 'external_write', toolCallId: 'unknown-outcome', input: {} }] },
    f.account,
    claim.generationRunId,
  );
  await f.messages.updateMessage(failed.id, { lifecycleStatus: 'failed' });
  await f.service.finish(claim.receipt!, { text: '', error: 'Interrupted after call' });
  await expect(f.service.claimOperation({ ...f.operation, retryFailed: true })).rejects.toThrow('SUBAGENT_RETRY_EFFECTS_REQUIRE_RECONCILIATION');
  const { ToolCallPermissionEntity } = await import('@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity');
  await f.db.getRepository(ToolCallPermissionEntity).delete({ agentId: f.parent.targetId! });
  await expect(f.service.claimOperation(f.operation)).rejects.toThrow('SUBAGENT_DELIVERY_NOT_GRANTED');
});

it('dispatcher recovery reuses the original USER and source card while only failed inference runs again', async () => {
  const f = await operationFixture();
  const generations: any[] = [];
  let fail = true;
  const generation = {
    // biome-ignore lint/correctness/useYield: Recovery fixture persists a terminal attempt without stream chunks.
    execute: async function* (input: any) {
      generations.push(input);
      expect(input.resumeUserMessageId).toBeDefined();
      const incoming = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: input.resumeUserMessageId });
      await input.onUserMessagePersisted({ messageId: incoming.id, generationRunId: input.generationRunId });
      const assistant = await f.messages.createAssistantConversationMessage(
        f.child.id,
        { text: fail ? 'Failed partial' : 'Recovered', streamParts: [], finishReason: fail ? 'error' : 'stop' },
        f.account,
        input.generationRunId,
      );
      if (fail) {
        await f.messages.updateMessage(assistant.id, { lifecycleStatus: 'failed' });
        throw new Error('PRE_TOOL_PROVIDER_FAILURE');
      }
      return 'Recovered';
    },
  };
  const makeDispatcher = (service = f.service) =>
    new SubagentMessageDispatcherService(
      logger,
      { queryById: (id: UUID) => f.db.getRepository(ConversationEntity).findOneByOrFail({ id }) } as never,
      { get: () => undefined } as never,
      undefined,
      generation as never,
      service,
    );
  const initial = await makeDispatcher().dispatch(f.operation);
  expect(initial.executionStatus).toBe('failed');
  expect(generations).toHaveLength(1);
  expect(generations[0].deliveryRecovery).toBe(false);
  expect((await makeDispatcher().dispatch(f.operation)).receiptId).toBe(initial.receiptId);
  expect(generations).toHaveLength(1);
  fail = false;
  const retry = await makeDispatcher().dispatch({ ...f.operation, retryFailed: true });
  expect(retry).toMatchObject({
    executionStatus: 'completed',
    receiptId: initial.receiptId,
    messageId: initial.messageId,
    sourceMessageId: initial.sourceMessageId,
    attempt: 2,
    text: 'Recovered',
  });
  expect(generations).toHaveLength(2);
  expect(generations[1].deliveryRecovery).toBe(true);
  expect(generations[1].generationRunId).not.toBe(generations[0].generationRunId);
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.child.id, role: MessageRole.USER } })).toBe(1);
  expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.parent.id } })).toBe(1);
  const reopened = await f.open();
  const restarted = makeDispatcher(new SubagentDeliveryService(reopened, f.settings));
  expect((await restarted.dispatch({ ...f.operation, retryFailed: true })).executionStatus).toBe('completed');
  expect(generations).toHaveLength(2);
});

it('rolls back operation, incoming USER and receipt together when receipt persistence fails', async () => {
  const f = await operationFixture();
  await f.db.query(
    "CREATE TRIGGER fail_delivery_source BEFORE INSERT ON message_entity WHEN NEW.contextExclusionReason = 'subagent_delivery_receipt' BEGIN SELECT RAISE(ABORT, 'atomic receipt failure'); END",
  );
  await expect(f.service.claimOperation(f.operation)).rejects.toThrow('atomic receipt failure');
  expect(await f.db.getRepository(MessageEntity).count()).toBe(0);
  expect(await f.db.query('SELECT * FROM subagent_delivery_operation')).toHaveLength(0);
  await f.db.query('DROP TRIGGER fail_delivery_source');
  expect((await f.service.claimOperation(f.operation)).mode).toBe('execute');
});

it('blocks ambiguous timestamp ordering and foreign-instance in-flight recovery without executing twice', async () => {
  const f = await operationFixture();
  const claim = await f.service.claimOperation(f.operation);
  await f.db.query('UPDATE subagent_delivery_operation SET ownerInstance=?', ['different-runtime-instance']);
  const db2 = await f.open();
  const restarted = new SubagentDeliveryService(db2, f.settings);
  const unknown = await restarted.claimOperation({ ...f.operation, retryFailed: true });
  expect(unknown.mode).toBe('reconciliation');
  expect(unknown.receipt?.executionStatus).toBe('processing');
  expect(await db2.getRepository(MessageEntity).count()).toBe(2);
  await f.service.finish(claim.receipt!, { text: '', error: 'Known terminal failure' });
  const original = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: claim.receipt!.messageId as UUID });
  await f.db.getRepository(MessageEntity).save({
    id: '00000000-0000-4000-8000-000000000001' as UUID,
    conversationId: f.child.id,
    actorUserId: f.account,
    role: MessageRole.USER,
    content: 'Intentionally newer but same timestamp',
    createdAt: original.createdAt,
    lifecycleStatus: 'completed',
  });
  await expect(restarted.claimOperation({ ...f.operation, retryFailed: true })).rejects.toThrow('SUBAGENT_RETRY_SUPERSEDED');
});

it('restart-unknown inline receipt remains terminal but requires reconciliation even when retryFailed is requested', async () => {
  const f = await operationFixture();
  const claim = await f.service.claimOperation(f.operation);
  const checkpoint = await f.db.query('SELECT id,providerMetadata,streamParts FROM message_entity ORDER BY id');
  // Discard the test runtime's live claim; restore the exact durable checkpoint to model a previous process's rows.
  await f.service.finish(claim.receipt!, { text: '', error: 'fixture owner teardown' });
  for (const row of checkpoint)
    await f.db.query('UPDATE message_entity SET providerMetadata=?,streamParts=? WHERE id=?', [row.providerMetadata, row.streamParts, row.id]);
  const reopened = await f.open();
  const restarted = new SubagentDeliveryService(reopened, f.settings);
  const result = await restarted.claimOperation({ ...f.operation, retryFailed: true });
  expect(result.mode).toBe('reconciliation');
  expect(result.receipt?.executionStatus).toBe('failed');
  expect(result.receipt?.error).toBe('runtime_restart');
  expect(result.generationRunId).toBe(claim.generationRunId);
  expect(result.receiptId).toBe(claim.receiptId);
  expect(await reopened.getRepository(MessageEntity).count()).toBe(2);
  expect((await restarted.claimOperation({ ...f.operation, retryFailed: true })).mode).toBe('reconciliation');
});
