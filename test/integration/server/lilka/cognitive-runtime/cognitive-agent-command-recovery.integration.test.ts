import { afterAll, beforeAll, expect, test } from 'bun:test';
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { jsonSchema } from 'ai';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskExecutionRecoveryService } from '@/server/lilka/tasks/domain/services/task-execution-recovery.service';
import { TaskTerminalService } from '@/server/lilka/tasks/domain/services/task-terminal.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { applyCognitivePolicyToProjectBehaviors, configureProjectRuntimeStrategy } from '../../../../fixtures/cognitive-runtime/project-runtime-behaviors';

// Inference responses and the isolated tool capability are fixtures. The SDK,
// repository, task/command input preparation, executor and recovery service are real.
let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
let server: ReturnType<typeof Bun.serve>;
let recoveredRun = false;
let effectPath: string;
let effectMarker = '';
let onToolEffect: (() => Promise<void>) | undefined;
type RequestBody = { model: string; messages: Array<{ role: string }> };
const requests: RequestBody[] = [];

function inferenceResponse(body: RequestBody) {
  const invokesTool = !recoveredRun && !body.messages.some((message) => message.role === 'tool');
  const delta = invokesTool
    ? {
        tool_calls: [
          {
            index: 0,
            id: `effect-${requests.length}`,
            type: 'function',
            function: { name: 'record_status', arguments: JSON.stringify({ value: effectMarker }) },
          },
        ],
      }
    : { content: recoveredRun ? 'Recovered visit completed.' : 'Initial visit completed.' };
  const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
  return new Response(
    chunk({ id: 'recovery', model: body.model, choices: [{ index: 0, delta, finish_reason: null }] }) +
      chunk({
        id: 'recovery',
        model: body.model,
        choices: [{ index: 0, delta: {}, finish_reason: invokesTool ? 'tool_calls' : 'stop' }],
        usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
      }) +
      'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

beforeAll(async () => {
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as RequestBody;
      requests.push(body);
      return inferenceResponse(body);
    },
  });
  harness = await createPersistedRuntimeHarness({
    model: { name: 'agent-command-legacy', baseUrl: `${server.url.origin}/v1` },
    extraModules: [TasksModule],
    withProject: true,
  });
  harness.app.get(ToolSetBuilderContract).buildToolSet = async () => ({
    record_status: {
      description: 'Record one isolated test effect',
      inputSchema: jsonSchema<{ value: string }>({
        type: 'object',
        properties: { value: { type: 'string', enum: [effectMarker] } },
        required: ['value'],
        additionalProperties: false,
      }),
      async execute(input) {
        await appendFile(effectPath, `${input.value}\n`);
        await onToolEffect?.();
        return { persisted: input.value };
      },
    },
  });
}, 30000);
afterAll(async () => {
  await harness?.close();
  await server?.stop(true);
});

async function createScenario(type: TaskType.AGENT | TaskType.COMMAND, explicit: boolean) {
  recoveredRun = false;
  onToolEffect = undefined;
  requests.length = 0;
  effectMarker = crypto.randomUUID();
  const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({});
  effectPath = join(project.localFolderPath!, `recovery-effect-${effectMarker}.txt`);
  const model = explicit
    ? await harness.app
        .get(CreateModelUseCase)
        .execute({ name: `own-${type}-${effectMarker}`, providerId: harness.model.provider.id, supportsStreaming: true, supportsTools: true })
    : harness.model;
  const preset = createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [{ kind: 'model', id: model.id }] });
  const cognitivePolicy = explicit
    ? { ...preset, memory: { ...preset.memory, retrieval: false, writeMode: 'disabled' as const }, knowledge: { ...preset.knowledge, retrieval: false } }
    : null;
  const agent = await harness.app.get(CreateAgentUseCase).execute({
    name: `${type}-${explicit}-${effectMarker}`,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    modelId: model.id,
    systemPrompt: 'Record the requested effect once and complete the current visit.',
    cognitivePolicy,
  });
  const behaviors = harness.app.get(SystemBehaviorService);
  if (cognitivePolicy) {
    await applyCognitivePolicyToProjectBehaviors(behaviors, project.id, cognitivePolicy);
  } else {
    await configureProjectRuntimeStrategy(behaviors, project.id, ExecutionStrategy.SYSTEM_2_ONLY, {
      modelId: model.id,
      decisionId: harness.decision.id,
    });
  }
  const input = `input-${crypto.randomUUID()}`;
  const command =
    type === TaskType.COMMAND
      ? await harness.app.get(CreateCommandUseCase).execute({
          projectId: project.id,
          name: `recover-${explicit}-${effectMarker}`,
          description: 'Persisted command recovery proof',
          inputTemplate: 'RECOVERY_COMMAND {{input}}',
        })
      : undefined;
  const task = await harness.app.get(TaskRepository).create({
    type,
    projectId: project.id,
    agentId: agent.id,
    commandId: command?.id,
    input,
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
  if (!task) throw new Error('Recovery task not persisted');
  return { task, agent, model, input, explicit, command, cognitivePolicy };
}

type Scenario = Awaited<ReturnType<typeof createScenario>>;
async function completeInitialVisit({ task }: Scenario) {
  await harness.app.get(ExecuteTaskUseCase).execute(task.id);
  const completed = await harness.app.get(TaskRepository).findById(task.id);
  if (completed?.status !== TaskStatus.COMPLETED) throw new Error(JSON.stringify({ output: completed?.output, terminalOutcome: completed?.terminalOutcome }));
  expect(completed.status).toBe(TaskStatus.COMPLETED);
  expect(completed.stepExecutions).toHaveLength(1);
  const record = completed.stepExecutions?.[0];
  if (!record) throw new Error('Completed execution record missing');
  expect(record.status).toBe('completed');
  const message = await harness.db.getRepository(MessageEntity).findOneByOrFail({ taskId: task.id, role: 'assistant' as never });
  expect(message.streamParts?.filter((part) => part.type === 'tool-result' && part.toolName === 'record_status')).toHaveLength(1);
  expect(await readFile(effectPath, 'utf8')).toBe(`${effectMarker}\n`);
  return { record, message };
}

type InitialVisit = Awaited<ReturnType<typeof completeInitialVisit>>;
async function recoverInterruptedVisit({ task, input }: Scenario, { record }: InitialVisit) {
  // Explicit crash-state simulation: preserve the completed visit/effect and add
  // a later visit interrupted before its inference. This does not promise replay
  // prevention for a tool whose effect was not durably recorded before a crash.
  await harness.db.getRepository(TaskEntity).update(task.id, {
    status: TaskStatus.RUNNING,
    terminalOutcome: null,
    executionRunnerId: 'lost-process',
    executionHeartbeatAt: new Date(0),
    stepExecutions: [record, { ...record, status: 'running', input, output: undefined, completedAt: undefined }],
  });
  const stale = await harness.app.get(TaskRepository).findById(task.id);
  if (!stale) throw new Error('Stale task missing');
  const offset = requests.length;
  recoveredRun = true;
  // Recovery dispatches the production executor without awaiting it. Observe
  // that exact Promise so the next scenario cannot race its final DB writes.
  const executor = harness.app.get(ExecuteTaskUseCase);
  const execute = executor.execute;
  let execution: ReturnType<ExecuteTaskUseCase['execute']> | undefined;
  executor.execute = (taskId) => {
    execution = execute.call(executor, taskId);
    return execution;
  };
  try {
    expect(await harness.app.get(TaskExecutionRecoveryService).recoverTask(stale)).toBe(true);
    if (!execution) throw new Error('Recovery did not invoke the production executor');
    await execution;
  } finally {
    executor.execute = execute;
  }
  const recovered = await harness.app.get(TaskRepository).findById(task.id);
  if (!recovered) throw new Error('Recovered task missing');
  return { recovered, resumedRequests: requests.slice(offset) };
}

function assertRecoveredState(
  { input, model, command }: Scenario,
  { record }: InitialVisit,
  { recovered, resumedRequests }: Awaited<ReturnType<typeof recoverInterruptedVisit>>,
) {
  expect(recovered.status).toBe(TaskStatus.COMPLETED);
  expect(recovered.stepExecutions?.some((visit) => visit.status === 'running')).toBe(false);
  expect(recovered.stepExecutions).toHaveLength(2);
  expect(recovered.stepExecutions?.[0]).toEqual(record);
  expect(recovered.stepExecutions?.[1]).toMatchObject({ input, status: 'completed', output: 'Recovered visit completed.' });
  expect(resumedRequests).toHaveLength(1);
  expect(resumedRequests[0].model).toBe(model.name);
  const providerContext = JSON.stringify(resumedRequests[0].messages);
  expect(providerContext).toContain(input);
  if (command) expect(providerContext).toContain(`RECOVERY_COMMAND ${input}`);
}

async function assertEffectsAndPolicy({ task, agent, model, explicit }: Scenario, { message }: InitialVisit) {
  expect(await readFile(effectPath, 'utf8')).toBe(`${effectMarker}\n`);
  const messages = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id, role: 'assistant' as never } });
  expect(messages).toHaveLength(2);
  expect(messages.find((row) => row.id === message.id)?.streamParts).toEqual(message.streamParts);
  const resumed = messages.find((row) => row.id !== message.id);
  expect(resumed?.lifecycleStatus).toBe('completed');
  if (!explicit) return;
  const loopEvents = resumed?.streamParts?.filter((part) => part.type === 'cognitive-operation' && part.payload.operation === 'loop') ?? [];
  expect(loopEvents.map((part) => part.payload.outcome)).toEqual(['requested', 'completed']);
  expect(loopEvents.every((part) => part.payload.engine?.id === model.id && part.payload.agentId === agent.id && part.payload.source === 'explicit')).toBe(
    true,
  );
}

for (const type of [TaskType.AGENT, TaskType.COMMAND] as const) {
  for (const explicit of [false, true]) {
    test(`CRU-01/24 ${type} recovery preserves ${explicit ? 'explicit' : 'legacy'} behavior and completed effects without stale running visits`, async () => {
      const scenario = await createScenario(type, explicit);
      const initial = await completeInitialVisit(scenario);
      const recovered = await recoverInterruptedVisit(scenario, initial);
      assertRecoveredState(scenario, initial, recovered);
      await assertEffectsAndPolicy(scenario, initial);
    }, 30000);
  }
}

for (const type of [TaskType.AGENT, TaskType.COMMAND] as const) {
  test(`CRU-24 ${type} recovery preparation failure closes stale visits before any engine call`, async () => {
    const scenario = await createScenario(type, true);
    const initial = await completeInitialVisit(scenario);
    await harness.db.getRepository(TaskEntity).update(scenario.task.id, { workspaceSelection: null });
    const { recovered, resumedRequests } = await recoverInterruptedVisit(scenario, initial);
    expect(recovered.status).toBe(TaskStatus.FAILED);
    expect(recovered.output).toContain('Escolha um checkout ou worktree');
    expect(recovered.stepExecutions).toEqual([initial.record]);
    expect(resumedRequests).toHaveLength(0);
    expect(await readFile(effectPath, 'utf8')).toBe(`${effectMarker}\n`);
    const message = await harness.db.getRepository(MessageEntity).findOneByOrFail({ id: initial.message.id });
    expect(message.streamParts).toEqual(initial.message.streamParts);
  }, 30000);
}

test('CRU-24 tool terminal commit preserves the actual executor completion written afterwards', async () => {
  const scenario = await createScenario(TaskType.AGENT, true);
  let accepted = false;
  onToolEffect = async () => {
    const active = await harness.app.get(TaskRepository).findById(scenario.task.id);
    expect(active?.stepExecutions?.[0].status).toBe('running');
    const terminal = await harness.app.get(TaskTerminalService).finalize({
      taskId: scenario.task.id,
      status: TaskStatus.COMPLETED,
      summary: 'Completion committed by the tool',
      executionAttemptId: active?.executionRunnerId,
    });
    accepted = terminal.applied;
    expect(terminal.task?.stepExecutions).toEqual([]);
  };
  const initial = await completeInitialVisit(scenario);
  expect(accepted).toBe(true);
  expect(initial.record.output).toBe('Initial visit completed.');
  const saved = await harness.app.get(TaskRepository).findById(scenario.task.id);
  expect(saved?.stepExecutions).toEqual([initial.record]);
  expect(saved?.terminalOutcome?.summary).toBe('Completion committed by the tool');
}, 30000);
