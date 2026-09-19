import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsonSchema } from 'ai';
import { Like } from 'typeorm';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import { MemoryContextContract } from '@/server/lilka/messages/domain/contracts/memory-context.contract';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { MemoryContextAdapter } from '@/server/lilka/messages/outbound/adapters/memory-context.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { createRealLmStudioHarness } from '../../../fixtures/cognitive-runtime/real-lmstudio-harness';

const logger = { info() {}, warn() {}, error() {}, debug() {} };
const enabled = process.env.LILKA_COGNITIVE_LMSTUDIO === '1';
describe.skipIf(!enabled)('CRU-18/29 actual persisted Agent memory lifecycle', () => {
  test('a configured trigger Agent writes audited memory, then a reloaded Agent uses it in a new conversation after process restart', async () => {
    const connection = await createRealLmStudioHarness();
    const model = { name: connection.modelName, baseUrl: connection.model.provider.baseUrl };
    await connection.close();
    const directory = await mkdtemp(join(tmpdir(), 'lilka-memory-lifecycle-'));
    const workspace = join(directory, 'workspace');
    // The trigger/task workspace is a disposable local fixture, never the user's checkout.
    for (const args of [
      ['init', '--quiet', workspace],
      [
        '-C',
        workspace,
        '-c',
        'user.name=Lilka fixture',
        '-c',
        'user.email=lilka-fixture@example.invalid',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '--allow-empty',
        '-m',
        'Temporary test workspace',
      ],
    ]) {
      const result = spawnSync('git', args, { encoding: 'utf8' });
      if (result.status !== 0) throw new Error(`Fixture workspace initialization failed: ${result.stderr}`);
    }
    const harness = await createPersistedRuntimeHarness({ model, withProject: true, extraModules: [TasksModule] });
    const runtimes = new MemoryRuntimeInstallService(logger as never, new MemoryRuntimeCatalogService());
    const paths = new MemoryStorePathService(join(directory, 'users'), join(directory, 'projects'));
    const makeGateway = () => new ScopedMemoryMcpGateway(logger as never, paths, runtimes, new MemoryMcpToolPolicyService());
    let gateway = makeGateway();
    let writing = true;
    let taskId: string | undefined;
    const marker = `PERSISTED_${randomUUID().replaceAll('-', '')}`;
    const path = 'notes/persisted-agent-token.md';
    const signal = AbortSignal.timeout(220000);
    try {
      const projects = harness.db.getRepository(ProjectEntity);
      const project = await projects.findOneByOrFail({ name: Like('Cognitive runtime %') });
      await projects.update(project.id, { localFolderPath: workspace, injectMemoryContext: true });
      const settingsUseCase = harness.app.get(GetOrCreateDefaultUserSettingsUseCase);
      const principal = resolvePrivateMemoryPrincipal(await settingsUseCase.execute());
      const definitions = new Map<string, ToolDefinition>();
      const configureMemory = () => {
        definitions.clear();
        new MemoryTools(
          { register: (name: string, definition: ToolDefinition) => definitions.set(name, definition) } as never,
          gateway,
          settingsUseCase,
          harness.app.get(MemoryCurationAuditService),
          projects,
          harness.db.getRepository(TaskEntity),
        ).registerAll();
        const adapter = new MemoryContextAdapter(
          new BuildMemoryContextUseCase(new MemoryContextService(gateway, projects)),
          harness.app.get(CognitiveRuntimeTurnCoordinator),
          harness.app.get(DecisionTelemetryService),
        );
        harness.app.get(MemoryContextContract).buildContext = adapter.buildContext.bind(adapter);
      };
      configureMemory();
      const providerTool = (
        await gateway.listTools({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: principal }, access: ['write'] })
      ).find((tool) => tool.name === 'memory_write_page');
      expect(providerTool).toBeDefined();
      harness.app.get(ToolSetBuilderContract).buildToolSet = async (_permissions, options) => {
        if (!writing) return {};
        const definition = definitions.get('write_operational_memory');
        if (!definition?.execute) throw new Error('Production memory definition unavailable');
        return {
          write_operational_memory: {
            description: `${definition.description} Available provider operation schema: ${JSON.stringify(providerTool)}`,
            inputSchema: jsonSchema<Record<string, unknown>>(definition.parametersSchema),
            execute: (input: Record<string, unknown>, execution: { abortSignal?: AbortSignal }) =>
              definition.execute!({ ...input, __activeTaskId: options?.taskContext?.taskId, __activeProjectId: options?.projectId }, execution.abortSignal),
          },
        } as never;
      };
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: {
          loop: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 120000 },
          memory_write: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 120000 },
        },
        memory: { scopes: ['user'], selectionFallback: 'retrieval_order' },
        knowledge: { retrieval: false },
      });
      const created = await harness.app.get(CreateAgentUseCase).execute({
        name: 'Persisted memory Agent',
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: project.id,
        modelId: harness.model.id,
        cognitivePolicy: policy,
        systemPrompt:
          'Follow the user request. Use the granted memory tool when asked to persist a fact. Never claim a write succeeded unless the tool confirms it. After writing, answer SAVED and stop. For retrieval requests, answer only the token found in the supplied memory context. /no_think',
      });
      const trigger = await harness.app
        .get(CreateTriggerUseCase)
        .execute({ name: 'Memory lifecycle validation', projectId: project.id, agentId: created.id, type: TriggerType.RECORDING_COMPLETE, isActive: true });
      await harness.app.get(FireEventTriggerUseCase).execute({
        type: TriggerType.RECORDING_COMPLETE,
        projectId: project.id,
        context: `Persist this user memory exactly once with write_operational_memory: scopeType=user, operation=memory_write_page, arguments.path=${path}, arguments.body="# Deployment verification\\nThe deployment verification token is ${marker}." Do not include sourceIds. After success reply SAVED and stop.`,
        source: { recordingId: randomUUID() },
      });
      const tasks = harness.db.getRepository(TaskEntity);
      let task: TaskEntity | null = null;
      while (!signal.aborted) {
        task = await tasks.findOne({ where: { agentId: created.id }, order: { createdAt: 'DESC' } });
        if (task) taskId = task.id;
        if (task && ['completed', 'failed', 'cancelled'].includes(task.status)) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      signal.throwIfAborted();
      if (task?.status !== 'completed') throw new Error(`Triggered memory execution failed: ${task?.output ?? 'task not created'}`);
      expect(task.triggerExecution?.triggerId).toBe(trigger.id);
      const writes = await harness.db.getRepository(MemoryCurationWriteEntity).find({ where: { taskId: task.id } });
      if (writes.length !== 1) {
        const diagnostic = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id } });
        console.info(
          JSON.stringify({
            diagnostic: 'missing-real-memory-write',
            messages: diagnostic.map((message) => ({
              content: message.content,
              parts: message.streamParts?.filter((part) => ['tool-call', 'tool-result', 'tool-error'].includes(part.type)),
            })),
          }),
        );
      }
      expect(writes).toHaveLength(1);
      expect(writes[0].status).toBe('completed');
      const messages = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id } });
      expect(
        messages.some(
          (message) =>
            message.role === 'assistant' &&
            message.lifecycleStatus === 'completed' &&
            message.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'write_operational_memory'),
        ),
      ).toBe(true);
      const operationEvents = await harness.db
        .getRepository(TraceEventEntity)
        .find({ where: { traceId: task.debugTraceId ?? undefined, type: 'cognitive.operation' } });
      expect(operationEvents.some((event) => event.payload?.operation === 'memory_write' && event.payload?.outcome === 'completed')).toBe(true);
      await gateway.onModuleDestroy();
      gateway = makeGateway();
      configureMemory();
      writing = false;
      const reloaded = await harness.app.get(QueryAgentByIdUseCase).execute(created.id);
      expect(reloaded.cognitivePolicy).toEqual(policy);
      const question = 'What is the deployment verification token in your persisted operational memory? Reply only with the exact token. Do not use tools.';
      expect(question).not.toContain(marker);
      const events: MessageStreamChunk[] = [];
      for await (const event of harness.app
        .get(GenerateConversationStreamUseCase)
        .execute({ agentId: reloaded.id, projectId: project.id, userPrompt: question, abortSignal: signal }))
        events.push(event);
      const conversation = events.find((event) => event.type === 'conversation-created');
      if (!conversation || conversation.type !== 'conversation-created') throw new Error('New conversation missing');
      const recovered = await harness.db
        .getRepository(MessageEntity)
        .findOneByOrFail({ conversationId: conversation.conversationId, role: 'assistant' as never });
      expect(recovered.lifecycleStatus).toBe('completed');
      expect(String(recovered.content).trim()).toBe(marker);
      expect(harness.stub.requests).toHaveLength(0);
      expect(harness.stub.modelRequests).toHaveLength(0);
      console.info(
        JSON.stringify({ model: model.name, boundary: 'persisted-trigger-Agent-production-audit-ai-memory-restart-new-conversation-use', status: 'PASS' }),
      );
    } finally {
      if (taskId) harness.app.get(TaskAbortRegistryService).abort(taskId);
      await gateway.onModuleDestroy();
      await harness.close();
      await rm(directory, { recursive: true, force: true });
    }
  }, 250000);
});
