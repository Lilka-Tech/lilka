import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { ToolGroupsSeed } from '@/server/lilka/tools/outbound/bootstrap/tool-groups.seed';
import { ToolMetadataSyncSeed } from '@/server/lilka/tools/outbound/bootstrap/tool-metadata-sync.seed';
import { DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { LilkaToolsOrchestrator } from '@/server/lilka/tools/outbound/tools/lilka-orchestrator';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { ModelScenario } from '../../../../fixtures/model-http';
import { createLilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

const FIXTURE_MODEL = 'vertical-chat-model';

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

async function bootstrapWorkspaceToolsAndGrant(harness: Awaited<ReturnType<typeof createLilkaAppHarness>>, agentId: UUID, toolNames: string[]): Promise<void> {
  await harness.app.get(ToolGroupsSeed).seedGroups();
  harness.app.get(LilkaToolsOrchestrator).registerAll();
  await harness.app.get(DotAgentsScriptToolsSeed).runBootstrap();
  await harness.app.get(DotAgentsToolLoaderService).loadUserScriptTools();
  await harness.app.get(ToolMetadataSyncSeed).sync();

  const queryTools = harness.app.get(QueryToolsUseCase);
  const givePermission = harness.app.get(GiveToolCallPermissionUseCase);

  for (const name of toolNames) {
    const [toolEntity] = await queryTools.execute({ name });
    if (!toolEntity) {
      throw new Error(`Expected bootstrapped workspace tool "${name}" to exist in SQLite`);
    }
    await givePermission.execute({
      agentId,
      kind: ToolCallPermissionKind.TOOL,
      toolId: toolEntity.id as UUID,
    } as ToolCallPermissionEntity);
  }
}

describe('Vertical backend integration — chat streaming, workspace tools, cancel, and trace persistence', () => {
  it('executes a real chat turn with streaming, workspace file_write + file_read tool loop, persisted messages, and execution trace', async () => {
    const targetRelPath = 'notes/vertical-output.txt';
    const expectedFileBody = 'Vertical integration payload 42';

    const scenario: ModelScenario = {
      id: 'vertical-chat-tools-loop',
      model: FIXTURE_MODEL,
      turns: [
        {
          id: 'turn-write-file',
          expect: {
            model: FIXTURE_MODEL,
            stream: true,
            validate: (req) => {
              const toolNames = (req.tools ?? []).map((t) => t.function?.name).filter(Boolean);
              for (const expectedTool of ['list_tools', 'search_tools', 'execute_tools']) {
                if (!toolNames.includes(expectedTool)) {
                  throw new Error(`Expected ${expectedTool} in model tool set, got: ${toolNames.join(', ')}`);
                }
              }
              const hasPrompt = req.messages.some((m) => m.role === 'user' && JSON.stringify(m.content).includes('Create and verify'));
              if (!hasPrompt) {
                throw new Error('Expected user prompt in first turn messages');
              }
            },
          },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call-file-write-1',
                name: 'execute_tools',
                arguments: JSON.stringify({
                  name: 'file_write',
                  arguments: { path: targetRelPath, content: expectedFileBody },
                }),
              },
            },
          ],
          finishReason: 'tool_calls',
        },
        {
          id: 'turn-read-file',
          expect: {
            model: FIXTURE_MODEL,
            stream: true,
            validate: (req) => {
              const serialized = JSON.stringify(req.messages);
              if (!serialized.includes('Successfully wrote')) {
                throw new Error(`Expected file_write tool result in turn 2 messages, got: ${serialized.slice(-500)}`);
              }
            },
          },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call-file-read-2',
                name: 'execute_tools',
                arguments: JSON.stringify({
                  name: 'file_read',
                  arguments: { path: targetRelPath },
                }),
              },
            },
          ],
          finishReason: 'tool_calls',
        },
        {
          id: 'turn-final-answer',
          expect: {
            model: FIXTURE_MODEL,
            stream: true,
            validate: (req) => {
              const serialized = JSON.stringify(req.messages);
              if (!serialized.includes(expectedFileBody)) {
                throw new Error(`Expected file_read result containing "${expectedFileBody}" in turn 3 messages`);
              }
            },
          },
          chunks: [{ text: 'Verified workspace file: ' }, { text: `${expectedFileBody}.` }],
          finishReason: 'stop',
        },
      ],
    };

    const harness = await createLilkaAppHarness({
      skipSeeds: true,
      withModelFixture: scenario,
      prefix: 'lilka-vertical-chat-tools',
    });

    try {
      const { model } = await harness.seedProviderAndModel({
        model: { name: FIXTURE_MODEL, supportsTools: true, supportsStreaming: true },
      });
      const project = await harness.seedProject({ name: 'Vertical Chat Project' });
      const projectRoot = project.localFolderPath!;
      await mkdir(join(projectRoot, 'notes'), { recursive: true });

      const agent = await harness.seedAgent({
        name: 'Workspace Tool Agent',
        systemPrompt: 'Use workspace tools accurately.',
        modelId: model.id,
        scopeProjectId: project.id,
        executionSequence: [{ type: 'model', id: model.id }],
      });

      await bootstrapWorkspaceToolsAndGrant(harness, agent.id, ['file_write', 'file_read']);

      const started = await harness.trpcClient.messageRouter.startConversationGeneration.mutate({
        agentId: agent.id,
        projectId: project.id,
        title: 'Vertical Chat Tools Verification',
        userPrompt: `Create and verify ${targetRelPath}`,
        context: { currentPath: projectRoot },
      });

      expect(started.runId).toBeTruthy();
      expect(started.conversationId).toBeTruthy();

      const completedRun = await pollUntil(
        () => harness.trpcClient.messageRouter.queryConversationGenerationRun.query({ runId: started.runId }),
        (run) => run !== null && ['completed', 'error', 'cancelled'].includes(run.status),
      );

      expect(completedRun?.status).toBe('completed');
      expect(completedRun?.error).toBeUndefined();

      // 1. Verify workspace file was truly written on disk by file_write
      const writtenPath = join(projectRoot, targetRelPath);
      expect(existsSync(writtenPath)).toBe(true);
      expect(await readFile(writtenPath, 'utf8')).toBe(expectedFileBody);

      // 2. Verify cursor-paginated streaming replay events include tool-call, tool-result, and text-delta
      const allReplayEvents: Array<{ payload?: { type?: string }; sequence: number; partIndex: number }> = [];
      let executionId: string | undefined;
      let afterSequence: number | undefined;
      let afterPartIndex: number | undefined;
      for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
        const replay = await harness.trpcClient.messageRouter.queryConversationGenerationReplayPage.query({
          conversationId: started.conversationId,
          runId: started.runId,
          ...(executionId ? { executionId } : {}),
          ...(afterSequence !== undefined ? { afterSequence } : {}),
          ...(afterPartIndex !== undefined ? { afterPartIndex } : {}),
        });
        if (replay.executionId) executionId = replay.executionId;
        if (replay.events.length === 0) break;
        allReplayEvents.push(...(replay.events as Array<{ payload?: { type?: string }; sequence: number; partIndex: number }>));
        const last = replay.events.at(-1) as { sequence: number; partIndex: number };
        afterSequence = last.sequence;
        afterPartIndex = last.partIndex;
        if (replay.terminal) break;
      }
      const eventTypes = new Set(allReplayEvents.map((evt) => evt.payload?.type));
      expect(eventTypes.has('text-delta') || eventTypes.has('text')).toBe(true);
      expect(eventTypes.has('tool-call')).toBe(true);
      expect(eventTypes.has('tool-result')).toBe(true);

      // 3. Verify persisted user and assistant messages via tRPC and SQLite
      const messagesPage = await harness.trpcClient.messageRouter.queryConversationMessagesPage.query({
        conversationId: started.conversationId,
        limit: 20,
      });
      expect(messagesPage.messages.length).toBeGreaterThanOrEqual(2);
      const assistantMessage = messagesPage.messages.find((msg) => msg.role === 'assistant');
      expect(assistantMessage).toBeDefined();
      expect(JSON.stringify(assistantMessage?.content)).toContain(`Verified workspace file: ${expectedFileBody}.`);

      const dbMessages = await harness.dataSource.getRepository(MessageEntity).find({
        where: { conversationId: started.conversationId as UUID },
      });
      expect(dbMessages.some((msg) => msg.role === 'user')).toBe(true);
      expect(dbMessages.some((msg) => msg.role === 'assistant')).toBe(true);

      // 4. Verify persisted execution trace & model calls in SQLite
      const traces = await harness.dataSource.getRepository(ExecutionTraceEntity).find({
        where: { conversationId: started.conversationId },
      });
      expect(traces.length).toBeGreaterThanOrEqual(1);
      const modelCalls = await harness.dataSource.getRepository(ExecutionModelCallEntity).find({
        where: { executionId: traces[0].id },
      });
      expect(modelCalls.length).toBeGreaterThanOrEqual(1);
      expect(modelCalls.some((call) => call.status === 'completed')).toBe(true);

      // 5. Verify all 3 loopback model HTTP turns ran and matched expectations
      harness.modelFixture.assertComplete();
    } finally {
      await harness.close();
    }
  }, 60_000);

  it('aborts an in-flight chat stream mid-turn via cancelConversationGeneration and settles cleanly', async () => {
    const cancelScenario: ModelScenario = {
      id: 'vertical-chat-mid-stream-cancel',
      model: FIXTURE_MODEL,
      turns: [
        {
          id: 'turn-cancelled-mid-stream',
          expect: {
            model: FIXTURE_MODEL,
            stream: true,
            validate: () => undefined,
          },
          chunks: [{ text: 'Partial streamed token before cancellation...' }, { barrier: 'hold-mid-stream' }, { text: 'NEVER_SHOULD_APPEAR' }],
          expectedOutcome: 'cancelled',
        },
      ],
    };

    const harness = await createLilkaAppHarness({
      skipSeeds: true,
      withModelFixture: cancelScenario,
      prefix: 'lilka-vertical-chat-cancel',
    });

    try {
      const { model } = await harness.seedProviderAndModel({
        model: { name: FIXTURE_MODEL, supportsTools: true, supportsStreaming: true },
      });
      const project = await harness.seedProject({ name: 'Vertical Cancel Project' });
      const agent = await harness.seedAgent({
        name: 'Cancellable Chat Agent',
        modelId: model.id,
        scopeProjectId: project.id,
        executionSequence: [{ type: 'model', id: model.id }],
      });

      const started = await harness.trpcClient.messageRouter.startConversationGeneration.mutate({
        agentId: agent.id,
        projectId: project.id,
        title: 'Mid-stream Cancel Test',
        userPrompt: 'Start a long response that will be cancelled.',
        context: { currentPath: project.localFolderPath! },
      });

      // Wait until the upstream model HTTP server has sent the first chunk and paused at the barrier
      await harness.modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'hold-mid-stream', 15_000);

      const cancelResult = await harness.trpcClient.messageRouter.cancelConversationGeneration.mutate({
        runId: started.runId,
        conversationId: started.conversationId,
      });
      expect(['cancelled', 'running']).toContain(cancelResult.status);

      const settledRun = await pollUntil(
        () => harness.trpcClient.messageRouter.queryConversationGenerationRun.query({ runId: started.runId }),
        (run) => run !== null && ['cancelled', 'completed', 'error'].includes(run.status),
      );
      expect(settledRun?.status).toBe('cancelled');

      // Active generation slot must be cleared
      const activeRun = await harness.trpcClient.messageRouter.queryActiveConversationGeneration.query({
        conversationId: started.conversationId,
      });
      expect(activeRun).toBeNull();

      // Upstream HTTP connection must have received abort/close cleanly and post-barrier text must not be persisted
      await harness.modelFixture.waitForEvent((event) => event.type === 'cancelled', 10_000);
      harness.modelFixture.assertComplete();

      const messagesPage = await harness.trpcClient.messageRouter.queryConversationMessagesPage.query({
        conversationId: started.conversationId,
        limit: 20,
      });
      expect(JSON.stringify(messagesPage.messages)).not.toContain('NEVER_SHOULD_APPEAR');
    } finally {
      await harness.close();
    }
  }, 60_000);
});
