import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { ModuleRef } from '@nestjs/core';
import { Like } from 'typeorm';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

// Only the decision HTTP transport and a harmless finite effect are fixtures.
// Agent permissions, production ToolSetBuilder, parent/child executors, schema
// validation, SDK streaming and persistence are exercised end-to-end.
let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
let project: ProjectEntity;
let effect: ToolEntity;
const effects: string[] = [];
const childOutputs = new Map<string, { status: string; child: string; code: string }>();
beforeAll(async () => {
  harness = await createPersistedRuntimeHarness({ withProject: true, extraModules: [TasksModule] });
  project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({ name: Like('Cognitive runtime %') });
  const parametersSchema = {
    type: 'object' as const,
    properties: { child: { type: 'string' as const, enum: ['A', 'B'] } },
    required: ['child'],
    additionalProperties: false,
  };
  effect = await harness.db
    .getRepository(ToolEntity)
    .save({ name: 'record_closed_child', description: 'Record completion of a finite child mission.', source: 'internal', parametersSchema });
  harness.app.get(ToolRegistryAdapter).register(effect.name, {
    name: effect.name,
    description: effect.description,
    group: 'validation',
    parametersSchema,
    execute: async ({ child }: { child: string }) => {
      effects.push(child);
      const output = { status: 'closed-child-effect', child, code: crypto.randomUUID() };
      childOutputs.set(child, output);
      return output;
    },
  });
  const production = await harness.app.select(MessagesModule).get(ModuleRef, { strict: true }).create(ToolSetBuilderAdapter);
  harness.app.get(ToolSetBuilderContract).buildToolSet = production.buildToolSet.bind(production);
}, 30000);
afterAll(async () => {
  await harness?.close();
});

function quiet(policy: CognitivePolicy): CognitivePolicy {
  return { ...policy, memory: { ...policy.memory, retrieval: false, writeMode: 'disabled' }, knowledge: { ...policy.knowledge, retrieval: false } };
}
async function decisionPolicy(name: string, delegation = false) {
  const source = await harness.db.getRepository(DecisionModelEntity).findOneByOrFail({ externalModelId: 'jev-offline' });
  const decision = await harness.db
    .getRepository(DecisionModelEntity)
    .save({ name, providerId: source.providerId, backendKind: source.backendKind, externalModelId: name, supportsSpeculativeFanOut: true });
  return quiet(
    createCognitivePreset(ExecutionStrategy.SYSTEM_1_ONLY, {
      generationEngines: [],
      decisionEngine: { kind: 'decision', id: decision.id },
      decisionPolicy: { enabledDomains: delegation ? ['tool_routing', 'tool_args_closed', 'subagent_routing'] : ['tool_routing', 'tool_args_closed'] },
    }),
  );
}

test.each([
  'parallel',
  'sequential',
] as const)('CRU-09/22/23 persisted closed parent executes a %s plan through its own runtime and returns both child results', async (strategy) => {
  effects.length = 0;
  childOutputs.clear();
  harness.stub.requests.length = 0;
  harness.stub.modelRequests.length = 0;
  const children: Awaited<ReturnType<CreateAgentUseCase['execute']>>[] = [];
  for (const name of ['A', 'B']) {
    children.push(
      await harness.app.get(CreateAgentUseCase).execute({
        name: `Finite ${strategy} child ${name}`,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: project.id,
        systemPrompt: 'Record your finite child completion once, then finish.',
        cognitivePolicy: await decisionPolicy(`child-${strategy}-${name}`),
        toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, toolId: effect.id as UUID }],
      }),
    );
  }
  const parent = await harness.app.get(CreateAgentUseCase).execute({
    name: `Finite ${strategy} parent`,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    systemPrompt: 'Delegate the same finite mission to both granted advisors once, then finish.',
    cognitivePolicy: await decisionPolicy(`parent-${strategy}`, true),
    toolCallPermissions: children.map((child) => ({ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: child.id })),
  });
  harness.stub.options.choose = (id, question, request) => {
    if (id === 'routing_action') {
      if (request.state.artifacts?.some((artifact) => artifact.kind === 'tool')) return 'DONE';
      return request.state.agentId === parent.id ? 'DELEGATE' : 'INVOKE_TOOL';
    }
    if (id === 'subagent_strategy') return strategy;
    if (id === 'subagent_count') return 'count:2';
    if (id === 'subagent_choice') return `agent:${children[0].id}`;
    if (id.startsWith('subagent_choice:')) return `agent:${children[1].id}`;
    if (id === 'tool_choice') return 'tool:record_closed_child';
    if (id === 'arg:child') return request.model.endsWith('-A') ? 'value:A' : 'value:B';
    return Object.keys(question.criteria)[0];
  };
  const events: MessageStreamChunk[] = [];
  for await (const event of harness.app
    .get(GenerateConversationStreamUseCase)
    .execute({ agentId: parent.id, projectId: project.id, userPrompt: 'Record each granted child completion.', abortSignal: AbortSignal.timeout(15000) }))
    events.push(event);
  const creation = events.find((event) => event.type === 'conversation-created');
  if (!creation || creation.type !== 'conversation-created') throw new Error('Conversation not created');
  const response = await harness.db.getRepository(MessageEntity).findOneByOrFail({ conversationId: creation.conversationId, role: 'assistant' as never });
  expect(response.lifecycleStatus).toBe('completed');
  expect([...effects].sort()).toEqual(['A', 'B']);
  if (strategy === 'sequential') expect(effects).toEqual(['A', 'B']);
  expect(response.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'cognitive_delegate')).toBe(true);
  const delegate = response.streamParts?.find((part) => part.type === 'tool-result' && part.toolName === 'cognitive_delegate')?.output as {
    children: Array<{ result: { text: string } }>;
  };
  expect(delegate.children.map(({ result }) => JSON.parse(result.text).toolResults[0].output)).toEqual([childOutputs.get('A'), childOutputs.get('B')]);
  const parentAfterChildren = harness.stub.requests.find(
    (request) => request.state.agentId === parent.id && request.state.artifacts?.some((artifact) => artifact.kind === 'tool'),
  );
  for (const output of childOutputs.values()) expect(JSON.stringify(parentAfterChildren?.state.artifacts)).toContain(output.code);
  expect(JSON.stringify(response.streamParts)).toContain(children[0].id);
  expect(JSON.stringify(response.streamParts)).toContain(children[1].id);
  expect(events.filter((event) => event.type === 'advisor-done')).toHaveLength(2);
  expect(new Set(harness.stub.requests.map((request) => request.model))).toEqual(new Set([`parent-${strategy}`, `child-${strategy}-A`, `child-${strategy}-B`]));
  expect(harness.stub.modelRequests).toHaveLength(0);
  const trace = await harness.db.getRepository(ExecutionTraceEntity).findOneByOrFail({ conversationId: creation.conversationId });
  const operations = await harness.db.getRepository(TraceEventEntity).find({ where: { traceId: trace.id, type: 'cognitive.operation' } });
  expect(operations.some((event) => event.payload?.operation === 'subagent_selection')).toBe(true);
  expect(new Set(operations.map((event) => event.payload?.agentId))).toEqual(new Set([parent.id, ...children.map((child) => child.id)]));
}, 30000);

test('CRU-09/24 a closed Agency executes legal handoffs, loopback and completion without generating its mission or arguments', async () => {
  harness.stub.requests.length = 0;
  harness.stub.modelRequests.length = 0;
  const base = await decisionPolicy('closed-agency');
  const routing = base.routes.tool_selection;
  if (!routing) throw new Error('Decision route missing');
  const agents = await Promise.all(
    ['Author', 'Review', 'Finalize'].map((name) =>
      harness.app.get(CreateAgentUseCase).execute({
        name: `Closed Agency ${name}`,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: project.id,
        systemPrompt: 'Carry the exact current mission through the allowed Agency transition.',
        cognitivePolicy: { ...base, routes: { ...base.routes, workflow_transition: routing } },
      }),
    ),
  );
  const agency = await harness.app.get(CreateAgencyUseCase).execute({ name: 'Closed finite Agency', description: 'No generated handoff instructions' });
  const steps: StepEntity[] = [];
  for (const [index, agent] of agents.entries())
    steps.push(
      await harness.app.get(CreateStepUseCase).execute({ agencyId: agency.id, name: ['Author', 'Review', 'Finalize'][index], order: index, agentId: agent.id }),
    );
  const terminal = await harness.db.getRepository(StepEntity).findOneByOrFail({ agencyId: agency.id, stepKind: 'final' as never });
  const update = harness.app.get(UpdateStepUseCase);
  await update.execute({ id: steps[0].id, allowedNextStepIds: [steps[1].id] });
  await update.execute({ id: steps[1].id, allowedNextStepIds: [steps[0].id, steps[2].id] });
  await update.execute({ id: steps[2].id, allowedNextStepIds: [terminal.id] });
  const targets = new Map<string, string[]>([
    [steps[0].id, [steps[1].id, steps[1].id]],
    [steps[1].id, [steps[0].id, steps[2].id]],
    [steps[2].id, [terminal.id]],
  ]);
  const selected: string[] = [];
  harness.stub.options.choose = (id, question, request) => {
    if (id === 'routing_action') return request.state.artifacts?.some((artifact) => artifact.kind === 'tool') ? 'DONE' : 'INVOKE_TOOL';
    if (id === 'tool_choice') return 'tool:send_task';
    if (id === 'workflow_transition') {
      const target = targets.get(request.state.stepId ?? '')?.shift();
      if (!target) throw new Error(`No planned transition for ${request.state.stepId}`);
      selected.push(target);
      return `step:${target}`;
    }
    return Object.keys(question.criteria)[0];
  };
  const mission = 'Carry this approved immutable instruction through every configured step.';
  const tasks = harness.app.get(TaskRepository);
  const task = await tasks.create({
    type: TaskType.AGENCY,
    projectId: project.id,
    agencyId: agency.id,
    input: mission,
    workspaceSelection: {
      version: 1,
      members: [
        {
          repositoryPath: project.localFolderPath!,
          repositoryRelativePath: '.',
          worktreePath: project.localFolderPath!,
          branch: 'main',
          detached: false,
          managed: false,
        },
      ],
    },
  });
  if (!task) throw new Error('Task not persisted');
  await harness.app.get(ExecuteTaskUseCase).execute(task.id);
  const saved = await tasks.findById(task.id);
  if (saved?.status !== 'completed') throw new Error(JSON.stringify({ status: saved?.status, output: saved?.output, steps: saved?.stepExecutions, selected }));
  expect(selected).toEqual([steps[1].id, steps[0].id, steps[1].id, steps[2].id, terminal.id]);
  const messages = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id } });
  const assistants = messages.filter((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed');
  expect(assistants).toHaveLength(5);
  const handoffs = assistants.flatMap((message) => message.streamParts?.filter((part) => part.type === 'tool-call' && part.toolName === 'send_task') ?? []);
  expect(handoffs).toHaveLength(5);
  expect(handoffs.map((part) => (part.type === 'tool-call' ? (part.input as { instruction: string }).instruction : ''))).toEqual(Array(5).fill(mission));
  expect(saved?.stepExecutions?.filter((step) => step.stepId === steps[0].id && step.status === 'completed')).toHaveLength(2);
  expect(saved?.stepExecutions?.filter((step) => step.stepId === steps[1].id && step.status === 'completed')).toHaveLength(2);
  const operations = await harness.db.getRepository(TraceEventEntity).find({ where: { traceId: saved!.debugTraceId!, type: 'cognitive.operation' } });
  expect(operations.filter((event) => event.payload?.operation === 'workflow_transition' && event.payload?.outcome === 'completed')).toHaveLength(5);
  expect(harness.stub.modelRequests).toHaveLength(0);
}, 30000);
