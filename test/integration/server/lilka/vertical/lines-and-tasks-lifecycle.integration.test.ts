import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { ModelScenario } from '../../../../fixtures/model-http';
import { createLilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

const LINE_MODEL = 'vertical-line-model';

async function pollUntil<T>(fn: () => Promise<T>, predicate: (value: T) => boolean, timeoutMs = 20_000, intervalMs = 50): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastValue: T;
  while (Date.now() < deadline) {
    lastValue = await fn();
    if (predicate(lastValue)) return lastValue;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition. Last value: ${JSON.stringify(lastValue!)}`);
}

describe('Vertical backend integration — Lines (Stations), project linking, task execution, and cancellation', () => {
  it('creates and updates a Line with Stations, links it to a Project, executes a 2-station task over real HTTP model turns, and persists outputs', async () => {
    const scenario: ModelScenario = {
      id: 'vertical-line-two-station-execution',
      model: LINE_MODEL,
      turns: [
        {
          id: 'plan-station-turn',
          expect: {
            model: LINE_MODEL,
            stream: true,
            validate: (req) => {
              const toolNames = (req.tools ?? []).map((t) => t.function?.name).filter(Boolean);
              if (!toolNames.includes('send_task')) {
                throw new Error(`Expected send_task tool in Plan station, got: ${toolNames.join(', ')}`);
              }
            },
          },
          chunks: [],
          finishReason: 'tool_calls',
        },
        {
          id: 'execute-station-turn',
          expect: {
            model: LINE_MODEL,
            stream: true,
            validate: (req) => {
              const serialized = JSON.stringify(req.messages);
              if (!serialized.includes('Apply the release checklist')) {
                throw new Error('Expected handoff instruction from Plan station in Execute station prompt');
              }
            },
          },
          chunks: [],
          finishReason: 'tool_calls',
        },
      ],
    };

    const harness = await createLilkaAppHarness({
      skipSeeds: true,
      withModelFixture: scenario,
      prefix: 'lilka-vertical-lines-tasks',
    });

    try {
      const { model } = await harness.seedProviderAndModel({
        model: { name: LINE_MODEL, supportsTools: true, supportsStreaming: true },
      });
      const project = await harness.seedProject({ name: 'Vertical Delivery Project' });

      const planner = await harness.seedAgent({
        name: 'Line Planner',
        systemPrompt: 'Plan work and hand off to Execute via send_task.',
        modelId: model.id,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: project.id,
        executionSequence: [{ type: 'model', id: model.id }],
      });
      const executor = await harness.seedAgent({
        name: 'Line Executor',
        systemPrompt: 'Execute plan and finalize via send_task to Finalizado.',
        modelId: model.id,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: project.id,
        executionSequence: [{ type: 'model', id: model.id }],
      });

      // 1. Create Line via tRPC
      const line = await harness.trpcClient.lineRouter.createLine.mutate({
        name: 'Vertical Delivery Line',
        description: 'Initial description',
        outputPath: harness.workspace.mkdir('line-outputs'),
        outputFormat: OutputFormat.MD,
      });
      expect(line.id).toBeTruthy();

      // Update Line metadata and link to Project before attaching project-scoped station agents
      const updatedLine = await harness.trpcClient.lineRouter.updateLine.mutate({
        id: line.id,
        description: 'Two-station Plan -> Execute delivery pipeline',
      });
      expect(updatedLine.description).toBe('Two-station Plan -> Execute delivery pipeline');

      const linkedProject = await harness.trpcClient.projectRouter.linkAgency.mutate({
        projectId: project.id,
        agencyId: line.id,
      });
      expect(linkedProject.id).toBe(project.id);

      const projectLines = await harness.trpcClient.lineRouter.queryLinesByProject.query({ projectId: project.id });
      expect(projectLines.some((item) => item.id === line.id)).toBe(true);

      // Inspect auto-created terminal stations
      const initialStations = await harness.trpcClient.stationRouter.queryStationsByLine.query(line.id);
      const finalStation = initialStations.find((station) => station.stepKind === 'final');
      expect(finalStation).toBeDefined();

      // 2. Create and update Stations via stationRouter
      const executeStation = await harness.trpcClient.stationRouter.createStation.mutate({
        agencyId: line.id,
        agentId: executor.id,
        name: 'Execute',
        description: 'Draft execute station',
      });
      const updatedExecuteStation = await harness.trpcClient.stationRouter.updateStation.mutate({
        id: executeStation.id,
        description: 'Finalize the checklist and send_task to Finalizado',
        allowedNextStepIds: [finalStation!.id],
      });
      expect(updatedExecuteStation?.description).toBe('Finalize the checklist and send_task to Finalizado');
      expect(updatedExecuteStation?.allowedNextStepIds).toEqual([finalStation!.id]);

      const planStation = await harness.trpcClient.stationRouter.createStation.mutate({
        agencyId: line.id,
        agentId: planner.id,
        name: 'Plan',
        description: 'Plan work and hand off to Execute',
        allowedNextStepIds: [executeStation.id],
      });

      await harness.trpcClient.lineRouter.updateLine.mutate({
        id: line.id,
        entryStepId: planStation.id,
      });

      // Populate exact station UUIDs into the model HTTP fixture turns before starting the task
      scenario.turns[0].chunks = [
        { text: 'Plan formulated for release checklist. ' },
        {
          toolCall: {
            index: 0,
            id: 'call-send-to-execute',
            name: 'send_task',
            arguments: JSON.stringify({
              targetStepId: executeStation.id,
              instruction: 'Apply the release checklist and finalize.',
            }),
          },
        },
      ];
      scenario.turns[1].chunks = [
        { text: 'Release checklist executed cleanly.' },
        {
          toolCall: {
            index: 0,
            id: 'call-send-to-final',
            name: 'send_task',
            arguments: JSON.stringify({
              targetStepId: finalStation!.id,
              instruction: 'Vertical line delivery completed.',
              label: 'concluído',
              walkthrough: 'Executed Plan and Execute stations end-to-end, applied the release checklist, and verified all vertical integration deliverables.',
            }),
          },
        },
      ];

      // 4. Create & start Task over tRPC
      const createdTask = await harness.trpcClient.taskRouter.createTask.mutate({
        type: TaskType.RAW,
        agencyId: line.id,
        projectId: project.id,
        input: 'Ship vertical integration milestone.',
        autoStart: false,
      });
      expect(createdTask?.id).toBeTruthy();

      await harness.trpcClient.taskRouter.startTask.mutate({ id: createdTask!.id });

      const finishedTask = await pollUntil(
        () => harness.trpcClient.taskRouter.queryTaskById.query({ id: createdTask!.id }),
        (task) => task !== null && [TaskStatus.COMPLETED, TaskStatus.FAILED, TaskStatus.CANCELLED].includes(task.status as TaskStatus),
      );

      expect(finishedTask?.status).toBe(TaskStatus.COMPLETED);
      expect(finishedTask?.terminalOutcome?.status).toBe('completed');
      expect(finishedTask?.output).toContain('Vertical line delivery completed.');

      const executedStepNames = (finishedTask?.stepExecutions ?? []).map((exec) => exec.stepName);
      expect(executedStepNames).toContain('Plan');
      expect(executedStepNames).toContain('Execute');

      const timeline = await harness.trpcClient.taskRouter.queryTaskExecutionTimeline.query({
        taskId: createdTask!.id,
      });
      expect(timeline?.task.id).toBe(createdTask!.id);
      expect(timeline?.task.status).toBe(TaskStatus.COMPLETED);
      expect(timeline?.messages.length).toBeGreaterThanOrEqual(2);

      // Confirm persisted SQLite state matches tRPC
      const persistedTask = await harness.dataSource.getRepository(TaskEntity).findOneByOrFail({ id: createdTask!.id });
      expect(persistedTask.status).toBe(TaskStatus.COMPLETED);
      expect(persistedTask.projectId).toBe(project.id);

      harness.modelFixture.assertComplete();
    } finally {
      await harness.close();
    }
  }, 60_000);

  it('cancels an actively executing Line task mid-station via taskRouter.cancelTask and persists cancelled status', async () => {
    const cancelScenario: ModelScenario = {
      id: 'vertical-line-task-cancel',
      model: LINE_MODEL,
      turns: [
        {
          id: 'in-flight-station-cancelled',
          expect: {
            model: LINE_MODEL,
            stream: true,
            validate: () => undefined,
          },
          chunks: [{ text: 'Station started work...' }, { barrier: 'hold-station-turn' }, { text: 'SHOULD_NOT_COMPLETE' }],
          expectedOutcome: 'cancelled',
        },
      ],
    };

    const harness = await createLilkaAppHarness({
      skipSeeds: true,
      withModelFixture: cancelScenario,
      prefix: 'lilka-vertical-lines-cancel',
    });

    try {
      const { model } = await harness.seedProviderAndModel({
        model: { name: LINE_MODEL, supportsTools: true, supportsStreaming: true },
      });
      const project = await harness.seedProject({ name: 'Vertical Cancel Line Project' });
      const worker = await harness.seedAgent({
        name: 'Slow Station Worker',
        modelId: model.id,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: project.id,
        executionSequence: [{ type: 'model', id: model.id }],
      });

      const line = await harness.trpcClient.lineRouter.createLine.mutate({
        name: 'Cancellable Line',
        description: 'Line for cancellation persistence verification',
        outputPath: harness.workspace.mkdir('cancel-line-outputs'),
        outputFormat: OutputFormat.MD,
      });
      await harness.trpcClient.projectRouter.linkAgency.mutate({ projectId: project.id, agencyId: line.id });

      const stations = await harness.trpcClient.stationRouter.queryStationsByLine.query(line.id);
      const finalStation = stations.find((station) => station.stepKind === 'final');
      expect(finalStation).toBeDefined();

      const workStation = await harness.trpcClient.stationRouter.createStation.mutate({
        agencyId: line.id,
        agentId: worker.id,
        name: 'LongWork',
        description: 'Long running station',
        allowedNextStepIds: [finalStation!.id],
      });
      await harness.trpcClient.lineRouter.updateLine.mutate({ id: line.id, entryStepId: workStation.id });

      const task = await harness.trpcClient.taskRouter.createTask.mutate({
        type: TaskType.RAW,
        agencyId: line.id,
        projectId: project.id,
        input: 'Start long running station and wait for cancel.',
        autoStart: true,
      });
      expect(task?.id).toBeTruthy();

      // Wait until the station's real HTTP model turn hits the barrier
      await harness.modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'hold-station-turn', 15_000);

      const cancelledResponse = await harness.trpcClient.taskRouter.cancelTask.mutate({ id: task!.id });
      expect(cancelledResponse?.status).toBe(TaskStatus.CANCELLED);

      const settledTask = await pollUntil(
        () => harness.trpcClient.taskRouter.queryTaskById.query({ id: task!.id }),
        (item) => item !== null && [TaskStatus.CANCELLED, TaskStatus.COMPLETED, TaskStatus.FAILED].includes(item.status as TaskStatus),
      );
      expect(settledTask?.status).toBe(TaskStatus.CANCELLED);

      // Verify cancellation is durably persisted in SQLite
      const persistedTask = await harness.dataSource.getRepository(TaskEntity).findOneByOrFail({ id: task!.id });
      expect(persistedTask.status).toBe(TaskStatus.CANCELLED);

      // Verify upstream HTTP request aborted cleanly and no further model turns ran
      await harness.modelFixture.waitForEvent((event) => event.type === 'cancelled', 10_000);
      harness.modelFixture.assertComplete();
    } finally {
      await harness.close();
    }
  }, 60_000);
});
