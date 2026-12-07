import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

describe('deterministic main chat context without a configured System 1', () => {
  let db: DataSource;
  let directory: string;
  beforeAll(async () => {
    db = await createLilkaSqliteDataSource().initialize();
    directory = await mkdtemp(join(tmpdir(), 'lilka-deterministic-chat-'));
  });
  afterAll(async () => {
    await db?.destroy();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  it('runs persisted default hooks and recovers AGENTS, chronicles and knowledge with no engine or credential call', async () => {
    const project = randomUUID(),
      agent = randomUUID(),
      conversation = randomUUID(),
      user = randomUUID();
    await mkdir(join(directory, '.agents'));
    await writeFile(join(directory, '.agents', 'agents.md'), 'Follow principal chat fixture instructions.');
    await db.getRepository(ProjectEntity).save({ id: project, name: 'Principal', ownerId: user, localFolderPath: directory, systemOneSettings: null });
    await db.getRepository(AgentEntity).save({ id: agent, name: 'lilkagent', scopeProjectId: project, injectKnowledgeContext: true });
    await db
      .getRepository(ConversationEntity)
      .save({ id: conversation, title: 'Principal', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: project });
    await db.getRepository(HistorySettingEntity).save({
      principalId: user,
      scopeType: 'project',
      scopeId: project,
      deviceId: 'fixture',
      chroniclesEnabled: true,
      policy: {} as never,
      rules: [],
      enabledAfter: new Date(0),
    });
    await db.getRepository(ChronicleEntity).save({
      scopeType: MemoryStoreScopeType.PROJECT,
      scopeId: project,
      localDate: '2026-10-17',
      revision: 1,
      summary: 'Earlier verified project decision.',
      sources: [],
      batchId: 'fixture',
      taskId: 'fixture',
      agencyVersion: 'fixture',
      promptVersion: 'fixture',
    });
    const defaults = new ProjectHookDefaultsService(db);
    await defaults.ensureForLilkagent(agent, project);
    const content = new HookContentStore();
    const knowledge = { buildContext: mock(async () => 'Retrieved project knowledge fixture.') };
    const actionExecutor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: db,
      moduleRef: { get: () => ({ getOrCreateDefault: async () => ({ id: user }) }) },
      content,
      knowledge,
      portableRoots: new PortableRootResolver(),
      portableFiles: new PortableFilesystem(),
    }) as HookLifecycleActionExecutor;
    const engine = {
      enrichMetadata: mock(async () => {
        throw new Error('SYSTEM_ONE_MUST_NOT_BE_CALLED');
      }),
      toolErrors: mock(() => 0),
      clear: mock(() => {}),
    };
    const sink = new ScopedLifecycleSink(
      db,
      async () => user,
      (action, event, owners, state) => actionExecutor.execute(action, event, owners, state),
      undefined,
      undefined,
      undefined,
      engine as never,
      undefined,
    );
    const result = await new ScopedConversationContextPlanExecutor(sink, content).execute({
      projectId: project,
      agentId: agent,
      conversationId: conversation,
      cwd: directory,
      prompt: 'Recover the project context.',
    });
    expect(result.instructions).toContain('Follow principal chat fixture instructions.');
    expect(result.turnContext).toContain('Earlier verified project decision.');
    expect(result.turnContext).toContain('Retrieved project knowledge fixture.');
    expect(knowledge.buildContext).toHaveBeenCalledWith({ agentId: agent, projectId: project, query: 'Recover the project context.' });
    expect(engine.enrichMetadata).not.toHaveBeenCalled();
    expect((await db.getRepository(ConversationEntity).findOneByOrFail({ id: conversation })).sessionContext).toContain(
      'Follow principal chat fixture instructions.',
    );
  });
});
