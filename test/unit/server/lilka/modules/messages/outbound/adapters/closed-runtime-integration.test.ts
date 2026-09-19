import { expect, test } from 'bun:test';
import { jsonSchema } from 'ai';
import {
  CognitiveRuntimeTurnCoordinator,
  type TurnPrepareInput,
} from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'];
const decision = { kind: 'decision', id: '00000000-0000-4000-8000-000000000010' };
const policy = CognitivePolicySchema.parse({
  version: 1,
  controller: 'closed',
  routes: Object.fromEntries(
    ['loop', 'tool_selection', 'tool_arguments', 'subagent_selection', 'workflow_transition'].map((name) => [name, { engines: [decision] }]),
  ),
});
const agent = {
  id: ids[0],
  name: 'Closed parent',
  systemPrompt: 'Use only granted actions.',
  cognitivePolicy: policy,
  toolUseMode: 'direct',
  skillUseMode: 'direct',
  mcpUseMode: 'direct',
};
const mission = 'Complete the existing mission.';
const permissions = ids.slice(1).map((id, i) => ({ kind: 'advisor', advisorAgentId: id, advisorAgent: { id, name: `Reviewer ${i}` } }));
function setup(mode: 'children' | 'filtered' | 'revoked' | 'workflow') {
  let available = true;
  let generationCalls = 0;
  const calls: TurnPrepareInput[] = [];
  const effects: unknown[] = [];
  let stepReads = 0;
  const empty = jsonSchema({ type: 'object', properties: {}, additionalProperties: false });
  const tools = {
    buildToolSet: async (_permissions: unknown, options: any) => {
      if (mode === 'workflow')
        return {
          send_task: {
            inputSchema: jsonSchema({
              type: 'object',
              properties: { instruction: { type: 'string' }, targetStepId: { type: 'string' }, label: { type: 'string' } },
              required: ['instruction', 'targetStepId'],
            }),
            execute: async (args: unknown) => {
              effects.push(args);
              return { success: true };
            },
          },
        };
      const result: Record<string, any> = {
        record: {
          inputSchema: empty,
          execute: async () => {
            effects.push('record');
            return { saved: true };
          },
        },
      };
      if (mode !== 'filtered' && available)
        for (const name of Object.keys(options.advisorBindings))
          result[name] = { inputSchema: jsonSchema({ type: 'object', properties: { question: { type: 'string' } }, required: ['question'] }) };
      return result;
    },
  };
  const coordinator = {
    shouldParticipate: () => true,
    prepareTurn: async (input: TurnPrepareInput) => {
      calls.push(input);
      if (calls.length > 1) return { routingAction: 'DONE', shadowRecords: [] };
      if (mode === 'filtered')
        return { routingAction: 'INVOKE_TOOL', materializedToolRouting: { toolName: 'record' }, prefilledToolArgs: {}, shadowRecords: [] };
      if (mode === 'workflow')
        return {
          routingAction: 'INVOKE_TOOL',
          materializedToolRouting: { toolName: 'send_task' },
          materializedWorkflowTransition: { kind: 'CONTINUE', targetStepId: 'final' },
          shadowRecords: [],
        };
      if (mode === 'revoked') available = false;
      return { routingAction: 'DELEGATE', materializedSubagentRouting: { agentIds: ids.slice(1), count: 2, strategy: 'parallel' }, shadowRecords: [] };
    },
  };
  const logger = createPinoLoggerMock();
  const adapter = new AiAdapter(
    logger as never,
    {
      getModelInstanceAsync: async () => {
        generationCalls++;
        throw new Error('No generation configured');
      },
    } as never,
    tools as never,
    {} as never,
    {
      async *consultAdvisorStream(input: any) {
        effects.push(input.advisorRef.id);
        yield { type: 'advisor-start', advisorSessionId: input.advisorRef.id, advisorId: input.advisorRef.id, advisorName: 'Reviewer', depth: 1 };
        return { text: `result:${input.advisorRef.id}` };
      },
    } as never,
    { queryToolInstructions: async () => '', querySkillInstructions: async () => '' } as never,
    new AiStreamMapper(),
    new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
    new AiStreamLogRedactorService(),
    { resolve: async () => ({ skills: [], mcpIds: [], toolPermissions: permissions }) } as never,
    {} as never,
    {} as never,
    {
      get: () => {
        throw new Error('Agent and StepContext must be injected directly');
      },
    } as never,
    undefined,
    undefined,
    undefined,
    coordinator as unknown as CognitiveRuntimeTurnCoordinator,
    {} as never,
    { queryAgentById: async (id: string) => ({ ...agent, id }) } as never,
    {
      queryTaskStepContext: async () => {
        stepReads++;
        return { id: 'step', agentId: agent.id, agencyId: 'agency', allowedNextStepIds: ['final'], finalStepId: 'final', agencyWorkflow: { members: [] } };
      },
    } as never,
  );
  const params = {
    agent,
    userSettings: { defaultTemperature: 0, defaultTimeout: 5000 },
    parsedPrompt: [{ type: 'text', text: mission }],
    history: [],
    model: { id: 'unused', name: 'unused' },
    memoryContext: { projectMemory: { scopeType: 'project', scopeId: 'project', entries: [{ id: 'memory', content: 'already selected' }] } },
    ...(mode === 'workflow'
      ? {
          taskContext: {
            taskId: 'task',
            stepId: 'step',
            agencyId: 'agency',
            completionMode: 'task_terminal',
            finalStepId: 'final',
            allowedNextStepIds: ['final'],
            stepCatalog: [{ id: 'final', name: 'Finalizado' }],
          },
        }
      : {}),
  };
  return {
    adapter,
    params,
    calls,
    effects,
    get generationCalls() {
      return generationCalls;
    },
    get stepReads() {
      return stepReads;
    },
  };
}
async function run(f: ReturnType<typeof setup>) {
  const chunks: any[] = [];
  const stream = f.adapter.generateStream(f.params as never);
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { chunks, result: next.value };
}
test('CRU-22 real SDK executes a composite closed plan once and returns each child to the parent loop', async () => {
  const f = setup('children');
  const result = await run(f);
  expect(f.effects.sort()).toEqual(ids.slice(1));
  expect(f.generationCalls).toBe(0);
  expect(result.chunks.filter((c) => c.type === 'advisor-start')).toHaveLength(2);
  expect(result.result.streamParts.some((p) => p.type === 'tool-result' && p.toolName === 'cognitive_delegate')).toBe(true);
  expect(f.calls).toHaveLength(2);
  expect(f.calls[0].memoryCandidates).toBeUndefined();
  expect(f.calls[0].domains).not.toContain('memory_routing');
  expect(f.calls[0].domains).not.toContain('knowledge_gate');
});
test('CRU-05 curation-filtered advisors never reappear as synthetic closed delegates', async () => {
  const f = setup('filtered');
  await run(f);
  expect(f.effects).toEqual(['record']);
  expect(f.calls[0].availableAgents).toEqual([]);
  expect(f.calls[0].availableTools.map((t) => t.name)).toEqual(['record']);
  expect(f.generationCalls).toBe(0);
});
test('CRU-13 a grant revoked after selection prevents every child effect', async () => {
  const f = setup('revoked');
  await expect(run(f)).rejects.toThrow();
  expect(f.effects).toEqual([]);
  expect(f.generationCalls).toBe(0);
});
test('CRU-24 closed handoff executes the original send_task with live authorization and terminal label', async () => {
  const f = setup('workflow');
  await run(f);
  expect(f.effects).toEqual([{ instruction: mission, targetStepId: 'final', label: 'concluído' }]);
  expect(f.stepReads).toBeGreaterThan(2);
  expect(f.calls[0].workflowTransitions).toMatchObject([{ targetStepId: 'final' }]);
  expect(f.generationCalls).toBe(0);
});
