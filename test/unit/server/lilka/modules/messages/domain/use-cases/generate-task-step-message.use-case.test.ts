import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';

const source = readFileSync(
  new URL('../../../../../../../../src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts', import.meta.url),
  'utf8',
);

describe('GenerateTaskStepMessageUseCase', () => {
  it('does not read the removed project memory-injection flag', () => {
    expect(source.includes('injectMemoryContext')).toBe(false);
  });

  it('does not retain a dedicated memory-injection decision method', () => {
    expect(source.includes('shouldInjectMemoryContext')).toBe(false);
  });

  describe('workflow_transition domain (D6)', () => {
    const catalog = [
      { id: 'step-review', name: 'Review' },
      { id: 'step-implement', name: 'Implement' },
      { id: 'step-qa', name: 'QA' },
      { id: 'step-secret', name: 'Not reachable from here' },
    ];

    function useCase(): any {
      return Object.create(GenerateTaskStepMessageUseCase.prototype);
    }

    it('builds workflow candidates from the fixture of 3 allowed next steps', () => {
      const allowedNextStepIds = ['step-review', 'step-implement', 'step-qa'];

      const candidates = useCase().buildWorkflowTransitionCandidates(allowedNextStepIds, catalog);

      expect(candidates).toHaveLength(3);
      expect(candidates).toEqual([
        { kind: 'CONTINUE', targetStepId: 'step-review', label: 'Review' },
        { kind: 'CONTINUE', targetStepId: 'step-implement', label: 'Implement' },
        { kind: 'CONTINUE', targetStepId: 'step-qa', label: 'QA' },
      ]);
    });

    it('excludes any step outside the allowed-next-step list from the candidate space', () => {
      const allowedNextStepIds = ['step-review', 'step-implement', 'step-qa'];

      const candidates = useCase().buildWorkflowTransitionCandidates(allowedNextStepIds, catalog);

      expect(candidates.some((candidate: { targetStepId?: string }) => candidate.targetStepId === 'step-secret')).toBe(false);
    });

    it('returns an empty candidate space when there are no legal next steps', () => {
      expect(useCase().buildWorkflowTransitionCandidates(undefined, catalog)).toEqual([]);
      expect(useCase().buildWorkflowTransitionCandidates([], catalog)).toEqual([]);
    });

    it('materializes a send_task plan that passes validateSendTaskRoute for an allowed target', () => {
      const materialized = useCase().materializeWorkflowSendTask({
        targetStepId: 'step-implement',
        completionMode: 'handoff',
        finalStepId: 'final-step',
        failStepId: 'fail-step',
        allowedNextStepIds: ['step-review', 'step-implement', 'step-qa'],
        catalog,
      });

      expect(materialized).toEqual({ resolvedStepId: 'step-implement', label: 'Implement' });
    });

    it('discards a materialized plan targeting a step outside the allowed list (illegal transition)', () => {
      const materialized = useCase().materializeWorkflowSendTask({
        targetStepId: 'step-secret',
        completionMode: 'handoff',
        finalStepId: 'final-step',
        failStepId: 'fail-step',
        allowedNextStepIds: ['step-review', 'step-implement', 'step-qa'],
        catalog,
      });

      expect(materialized).toBeNull();
    });

    it('returns null when no workflow plan is proposed', () => {
      const materialized = useCase().materializeWorkflowSendTask({
        targetStepId: undefined,
        completionMode: 'handoff',
        allowedNextStepIds: ['step-review'],
        catalog,
      });

      expect(materialized).toBeNull();
    });
  });
});

it('persists a failed task message when capability validation fails before generation', async () => {
  const messages: Array<Record<string, any>> = [];
  let modelCalls = 0;
  const controller = new AbortController();
  let knowledgeSignal: AbortSignal | undefined;
  const failure = new Error('ENGINE_CAPABILITY_UNSUPPORTED');
  const useCase = Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
    logger: { info() {}, warn() {}, error() {} },
    fallbackContinuation: new FallbackContinuationService(),
    resolveStepContext: async () => ({ id: 'step-1', name: 'Step', agentId: 'agent-1' }),
    agentService: { queryAgentById: async () => ({ id: 'agent-1', resolvedExecutionSequence: [] }) },
    promptDirectiveResolver: { resolve: async (prompt: string) => ({ prompt, originalPrompt: prompt, parts: [] }) },
    localAttachmentResolver: { resolve: async () => [] },
    userSettingsService: { getOrCreateDefault: async () => ({}) },
    userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
    memoryContext: { buildContext: async () => ({}) },
    knowledgeContext: {
      prepareContext: async (input: { abortSignal?: AbortSignal }) => {
        knowledgeSignal = input.abortSignal;
        throw failure;
      },
    },
    aiContract: {
      generateStream: () => {
        modelCalls++;
        throw new Error('must not generate');
      },
    },
    streamIdlePauseTracker: { clear() {} },
    messagesRepository: {
      createUserTaskMessage: async () => {
        const message = { id: 'user', role: 'user' };
        messages.push(message);
        return message;
      },
      createAssistantTaskMessage: async (
        _id: string,
        _stepId: string,
        generation: any,
        _actor: unknown,
        terminal: import('@/server/lilka/messages/domain/repositories/messages.repository').InterruptedAssistantPersistence,
      ) => {
        expect(terminal.lifecycleStatus).toBe('failed');
        expect(terminal.id).toMatch(/^[0-9a-f-]{36}$/);
        const message = {
          id: terminal.id,
          role: 'assistant',
          ...generation,
          lifecycleStatus: terminal.lifecycleStatus,
          failedAt: terminal.at,
          completedAt: null,
        };
        messages.push(message);
        return message;
      },
      updateMessage: async (id: string, update: any) => Object.assign(messages.find((message) => message.id === id)!, update),
    },
  }) as GenerateTaskStepMessageUseCase;
  await expect(useCase.execute({ taskId: 'task-1', agentId: 'agent-1', input: 'Look up the policy', abortSignal: controller.signal })).rejects.toBe(failure);
  expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
  expect(messages[1]).toMatchObject({
    lifecycleStatus: 'failed',
    completedAt: null,
    text: 'ENGINE_CAPABILITY_UNSUPPORTED',
  });
  expect(messages[1]?.failedAt).toBeInstanceOf(Date);
  expect(modelCalls).toBe(0);
  expect(knowledgeSignal).toBe(controller.signal);
});
