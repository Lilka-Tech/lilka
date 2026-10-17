import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOpenAI } from '@ai-sdk/openai';
import { jsonSchema } from 'ai';
import { A2uiMessageValidationService } from '@/server/lilka/a2ui/domain/services/a2ui-message-validation.service';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { A2uiResponseStreamService } from '@/server/lilka/messages/domain/services/a2ui-response-stream.service';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, warn() {}, error() {}, debug() {} };

describe('task context assembly and transport', () => {
  it('delivers scoped assembly sources, original mission and explicit skill to a local native provider and ACP instructions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-task-context-'));
    const db = await createLilkaSqliteDataSource().initialize();
    const requests: any[] = [];
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        requests.push(await request.json());
        const chunk = {
          id: 'fixture',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'local-fixture',
          choices: [{ index: 0, delta: { content: 'CONTEXT_VERIFIED' }, finish_reason: null }],
        };
        return new Response(
          `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
    });
    try {
      const user = randomUUID(),
        project = randomUUID(),
        agentId = randomUUID(),
        taskId = randomUUID();
      await mkdir(join(directory, '.agents'));
      await writeFile(join(directory, '.agents', 'agents.md'), 'AGENTS_TASK_MARKER');
      await db.getRepository(ProjectEntity).save({ id: project, name: 'Context fixture', ownerId: user, localFolderPath: directory });
      await db.getRepository(AgentEntity).save({ id: agentId, name: 'Context agent', scopeProjectId: project });
      await db.getRepository(TaskEntity).save({ id: taskId, projectId: project, input: 'ORIGINAL_MISSION' });
      await db.getRepository(HistorySettingEntity).save({
        principalId: user,
        scopeType: 'project',
        scopeId: project,
        deviceId: randomUUID(),
        policy: {} as never,
        rules: [],
        enabledAfter: new Date(0),
        chroniclesEnabled: true,
      });
      await db.getRepository(ChronicleEntity).save({
        scopeType: MemoryStoreScopeType.PROJECT,
        scopeId: project,
        localDate: '2026-10-17',
        revision: 1,
        summary: 'CHRONICLE_TASK_MARKER',
        sources: [],
        batchId: 'fixture',
        taskId,
        agencyVersion: 'fixture',
        promptVersion: 'fixture',
      });
      const content = new HookContentStore();
      const store = new NativeMemoryStoreService(db);
      const scopeInput = (type: MemoryStoreScopeType) => ({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type, id: type === MemoryStoreScopeType.USER ? user : project },
        ...(type === MemoryStoreScopeType.PROJECT ? { project: { id: project } } : {}),
      });
      for (const [type, prefix] of [
        [MemoryStoreScopeType.USER, 'USER'],
        [MemoryStoreScopeType.PROJECT, 'PROJECT'],
      ] as const) {
        await store.write(scopeInput(type), { path: 'memory.md', body: `${prefix}_PRINCIPAL_MARKER` });
        await store.write(scopeInput(type), { path: 'facts/retrieved.md', body: `${prefix}_RETRIEVED_MARKER` });
      }
      const memoryService = new MemoryContextService(
        store,
        db.getRepository(ProjectEntity),
        { execute: async () => ({ id: user }) } as never,
        { migrate: async () => ({ conflicts: 0 }), principalConfiguration: async () => ({ pending: false }) } as never,
        logger as never,
        { retrieve: async (input: any) => ({ records: [await store.read(input, 'facts/retrieved.md')].filter(Boolean) }) } as never,
      );
      const memories = { buildContext: (input: any) => memoryService.build(input) };
      const actionExecutor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
        dataSource: db,
        moduleRef: { get: () => ({ getOrCreateDefault: async () => ({ id: user }) }) },
        content,
        memories,
        knowledge: { buildContext: async () => 'KNOWLEDGE_TASK_MARKER' },
        portableRoots: { resolveForProject: async () => ({ root: join(directory, '.agents'), mode: 'embedded' }) },
        portableFiles: { readText: async (root: string, path: string) => readFile(join(root, path), 'utf8') },
      }) as HookLifecycleActionExecutor;
      const repo = new HookConfigurationRepository(db);
      for (const source of ['agents-md', 'project-chronicles', 'knowledge', 'user-memory', 'project-memory']) {
        await repo.createDefinition(
          {
            ownerType: 'project',
            ownerId: project,
            event: 'user_message_before',
            resolution: 'compose',
            enabled: true,
            order: 0,
            condition: null,
            revision: 1,
          },
          [
            {
              id: randomUUID(),
              kind: 'retrieval',
              enabled: true,
              order: 0,
              condition: null,
              revision: 1,
              config: {
                id: randomUUID(),
                kind: 'retrieval',
                enabled: true,
                order: 0,
                condition: null,
                source: { type: 'retrieval', id: source },
                queryTemplate: '{{prompt}}',
                limit: 5,
              },
              failurePolicy: { kind: 'stop' },
            },
          ] as never,
        );
      }
      const boundaries: any[] = [];
      const sink = new ScopedLifecycleSink(
        db,
        async () => user,
        (action, event, scope, state) => actionExecutor.execute(action, event, scope, state),
        undefined,
        (event) => {
          boundaries.push(event);
        },
      );
      const hooks = new ConversationContextHookService(new ScopedConversationContextPlanExecutor(sink, content));
      const localModel = createOpenAI({ apiKey: 'local-fixture', baseURL: `http://127.0.0.1:${server.port}/v1` }).chat('local-fixture');
      const skill = { id: randomUUID(), name: 'Explicit fixture', description: 'Skill fixture', files: [{ path: 'SKILL.md', content: 'EXPLICIT_TASK_SKILL' }] };
      const resolver = { resolve: async () => ({ skills: [skill], toolPermissions: [] }) };
      const ai = new AiAdapter(
        logger as never,
        { getModelInstanceAsync: async () => localModel } as never,
        {
          buildToolSet: async () => ({
            search_tools: { description: 'Discover permitted tools', inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => [] },
            execute_tool: { description: 'Execute discovered tool', inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => ({}) },
          }),
        } as never,
        {} as never,
        {} as never,
        new AiStreamMapper(),
        new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
        new AiStreamLogRedactorService(),
        resolver as never,
        {} as never,
        new A2uiResponseStreamService(new A2uiMessageValidationService()),
      );
      const model = { id: randomUUID(), name: 'local-fixture', supportsTools: true, contextWindow: 128000 };
      const agent = {
        id: agentId,
        name: 'Context agent',
        systemPrompt: 'IDENTITY_MARKER',
        model,
        resolvedExecutionSequence: [{ type: 'model', entity: model }],
      };
      const backendInputs: any[] = [];
      const useCase = Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
        logger,
        fallbackContinuation: new FallbackContinuationService(),
        contextHooks: hooks,
        guideResolver: {
          resolve: async () => ({
            injected: [
              {
                id: 'project-instructions',
                name: 'Project instructions',
                kind: 'project-instructions',
                content: 'AGENTS_TASK_MARKER',
                reasons: [],
                required: true,
              },
            ],
            discoverable: [],
            failures: [],
          }),
        },
        resolveStepContext: async () => ({
          id: null,
          name: 'Review role',
          description: 'ROLE_MARKER',
          agentId,
          agencyWorkflow: { description: 'AGENCY_GOAL_MARKER', members: [] },
          allowedNextStepIds: ['next-step'],
        }),
        agentService: { queryAgentById: async () => agent },
        promptDirectiveResolver: {
          resolve: async (prompt: string) => ({
            prompt,
            originalPrompt: prompt,
            explicitSkills: [skill],
            parts: [{ type: 'file', mediaType: 'text/markdown', url: `skill://${skill.id}/SKILL.md`, textPreview: 'EXPLICIT_TASK_SKILL' }],
          }),
        },
        localAttachmentResolver: { resolve: async () => [] },
        userSettingsService: { getOrCreateDefault: async () => ({ id: user }) },
        userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
        memoryContext: memories,
        knowledgeContext: {
          prepareContext: async () => {
            throw new Error('Knowledge must not be retrieved twice');
          },
        },
        capabilityResolver: resolver,
        aiContract: {
          generateStream: (params: any) => {
            backendInputs.push(params);
            return ai.generateStream(params);
          },
        },
        streamCollector: new AssistantStreamCollectorService(),
        messageStream: { publishTaskChunk() {} },
        streamIdlePauseTracker: { clear() {}, enter() {}, exit() {} },
        messagesRepository: {
          createUserTaskMessage: async () => ({ id: randomUUID() }),
          createAssistantTaskMessage: async () => ({ id: randomUUID() }),
          updateMessage: async () => {},
        },
      }) as GenerateTaskStepMessageUseCase;
      const result = await useCase.execute({
        taskId,
        projectId: project,
        agentId,
        input: 'HANDOFF_INPUT',
        inputSource: 'previous-step-output',
        originalTaskInput: 'ORIGINAL_MISSION',
        context: { currentPath: directory },
      });
      expect(result.output).toBe('CONTEXT_VERIFIED');
      expect(requests).toHaveLength(1);
      const nativePayload = JSON.stringify(requests[0]);
      for (const marker of [
        'IDENTITY_MARKER',
        'AGENCY_GOAL_MARKER',
        'ROLE_MARKER',
        'ORIGINAL_MISSION',
        'HANDOFF_INPUT',
        'AGENTS_TASK_MARKER',
        'CHRONICLE_TASK_MARKER',
        'KNOWLEDGE_TASK_MARKER',
        'USER_PRINCIPAL_MARKER',
        'PROJECT_PRINCIPAL_MARKER',
        'USER_RETRIEVED_MARKER',
        'PROJECT_RETRIEVED_MARKER',
        'EXPLICIT_TASK_SKILL',
      ])
        expect(nativePayload).toContain(marker);
      for (const marker of ['EXPLICIT_TASK_SKILL', 'AGENTS_TASK_MARKER', 'CHRONICLE_TASK_MARKER', 'KNOWLEDGE_TASK_MARKER'])
        expect(nativePayload.match(new RegExp(marker, 'g'))).toHaveLength(1);
      expect(nativePayload).toContain('USER memory retrieval (private');
      expect(nativePayload).toContain('PROJECT memory retrieval (active project only)');
      expect(requests[0].tools.map((tool: any) => tool.function.name)).toEqual(['search_tools', 'execute_tool']);
      expect(await db.getRepository(ConversationEntity).count()).toBe(0);
      const acpInputs: any[] = [];
      (agent as any).resolvedExecutionSequence = [{ type: 'acp', entity: { id: randomUUID(), name: 'Local deterministic ACP' } }];
      (useCase as any).acpStream = {
        generateStream: async function* (params: any) {
          acpInputs.push(params);
          yield { type: 'text-delta', text: 'ACP_VERIFIED' };
          return { text: 'ACP_VERIFIED', streamParts: [] };
        },
      };
      const acpResult = await useCase.execute({
        taskId,
        projectId: project,
        agentId,
        input: 'HANDOFF_INPUT',
        inputSource: 'previous-step-output',
        originalTaskInput: 'ORIGINAL_MISSION',
        context: { currentPath: directory },
      });
      expect(acpResult.output).toBe('ACP_VERIFIED');
      expect(acpInputs).toHaveLength(1);
      const params = acpInputs[0];
      expect(params.suppliedSkillIds).toEqual([skill.id]);
      const acp = Object.create(AcpStreamAdapter.prototype) as any;
      const blocks = acp.buildInstructionBlocks(
        agent,
        [skill],
        params.agencyContext,
        params.memoryContext,
        params.conversationContext,
        params.knowledgeContext,
        params.sessionContext,
        params.guideContext,
        params.taskMissionContext,
        true,
        undefined,
        false,
        'HANDOFF_INPUT',
        [skill.id],
      );
      const acpPayload = acp.buildTransportPrompt([], params.userPrompt, blocks);
      for (const marker of [
        'ORIGINAL_MISSION',
        'AGENTS_TASK_MARKER',
        'CHRONICLE_TASK_MARKER',
        'KNOWLEDGE_TASK_MARKER',
        'USER_PRINCIPAL_MARKER',
        'PROJECT_PRINCIPAL_MARKER',
        'USER_RETRIEVED_MARKER',
        'PROJECT_RETRIEVED_MARKER',
      ])
        expect(acpPayload).toContain(marker);
      expect(acpPayload.match(/EXPLICIT_TASK_SKILL/g)).toHaveLength(1);
      const captured = await hooks.capture({ projectId: project, agentId, taskId, generationRunId: randomUUID(), prompt: 'Custom instruction fixture' });
      (useCase as any).contextHooks = { capture: async () => ({ ...captured, instructions: 'CUSTOM_INSTRUCTIONS_ONLY' }) };
      await useCase.execute({ taskId, projectId: project, agentId, input: 'Custom hook should not hide AGENTS' });
      expect(acpInputs[1].sessionContext).toBe('CUSTOM_INSTRUCTIONS_ONLY');
      expect(acpInputs[1].guideContext.injected[0].content).toBe('AGENTS_TASK_MARKER');

      expect(boundaries.every((event) => event.operationKind === 'assembly' && event.userMessageCount === undefined && !event.conversationId)).toBe(true);
      expect(boundaries.some((event) => event.eventName === 'agent_message_after')).toBe(false);
      await db.getRepository(TaskEntity).update(taskId, { projectId: randomUUID() });
      await expect(hooks.capture({ projectId: project, agentId, taskId, generationRunId: randomUUID(), prompt: 'Isolated mismatch' })).rejects.toThrow(
        'HOOK_TASK_PROJECT_MISMATCH',
      );
    } finally {
      server.stop(true);
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
