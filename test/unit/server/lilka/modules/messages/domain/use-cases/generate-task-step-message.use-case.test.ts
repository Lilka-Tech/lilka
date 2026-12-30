import { describe, expect, it } from 'bun:test';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { StepContextAdapter } from '@/server/lilka/messages/outbound/adapters/step-context.adapter';

for (const type of ['model', 'acp'] as const) {
  it(`narrows the same agent independently per station, including hooks and explicit skills (${type})`, async () => {
    const model = { id: 'backend', name: 'fixture' };
    const skill = { id: 'skill-id', name: 'Edit' };
    const permissions = [
      { kind: 'tool', tool: { name: 'file_write' } },
      { kind: 'mcp', mcp: { name: 'render' } },
      { kind: 'skill', skill },
    ];
    const shared = Object.freeze({
      id: 'agent',
      name: 'Shared',
      injectUserMemory: false,
      injectProjectMemory: true,
      injectKnowledgeContext: true,
      injectSkillMarkdown: true,
      toolCallPermissions: permissions,
      resolvedExecutionSequence: [{ type, entity: model }],
    });
    const ceiling = { userMemory: true, projectMemory: false, knowledge: false, toolNames: [], skillNames: [], mcpNames: [] };
    const steps = new StepContextAdapter(
      {
        execute: async (id: string) => ({
          id,
          agentId: shared.id,
          agencyId: 'line',
          name: id,
          stationConfig: id === 'Review' ? { harness: ceiling } : undefined,
        }),
      } as never,
      { execute: async () => ({ name: 'Film', description: 'Produce an export', steps: [] }) } as never,
      { resolveFinalStepId: () => null, resolveFailStepId: () => null } as never,
    );
    const calls: any[] = [];
    const hooks: unknown[] = [];
    let retrievals = 0;
    const backend = {
      generateStream: async function* (params: any) {
        calls.push(params);
        yield { type: 'text-delta', text: 'ok' };
        return { text: 'ok', streamParts: [] };
      },
    };
    const runner = Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
      logger: { info() {}, warn() {}, error() {} },
      fallbackContinuation: new FallbackContinuationService(),
      stepContextService: steps,
      agentService: { queryAgentById: async () => shared },
      capabilityResolver: { resolve: async () => ({ skills: [skill], toolPermissions: permissions }) },
      contextHooks: {
        capture: async ({ stationHarness }: any) => {
          hooks.push(stationHarness);
          return {};
        },
      },
      knowledgeContext: {
        prepareContext: async () => {
          retrievals++;
          return { context: 'linked knowledge', citations: [] };
        },
      },
      memoryContext: { buildContext: async ({ agent }: any) => ({ project: agent.injectProjectMemory, user: agent.injectUserMemory }) },
      promptDirectiveResolver: {
        resolve: async (prompt: string) => ({
          prompt,
          parts: [{ type: 'file', url: 'skill://skill-id/SKILL.md', textPreview: 'editing procedure' }],
        }),
      },
      localAttachmentResolver: { resolve: async () => [] },
      userSettingsService: { getOrCreateDefault: async () => ({ id: 'user', defaultTimeout: 30000 }) },
      userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
      streamIdlePauseTracker: { clear() {}, isPaused: () => false },
      acpUserPromptCoordinator: { hasPending: () => false },
      messagesRepository: {
        createUserTaskMessage: async () => ({ id: 'user-msg' }),
        createAssistantTaskMessage: async () => ({ id: 'agent-msg' }),
        updateMessage: async () => {},
      },
      streamCollector: {
        collect: async (stream: AsyncGenerator) => {
          await stream.next();
          return (await stream.next()).value;
        },
      },
      aiContract: backend,
      acpStream: backend,
    }) as GenerateTaskStepMessageUseCase;
    for (const stepId of ['Review', 'Edit']) await runner.execute({ stepId, taskId: 'task', projectId: 'p', input: 'Brief' });
    const [review, edit] = calls;
    expect(hooks[0]).toMatchObject({ userMemory: false, projectMemory: false, knowledge: false });
    expect(hooks[1]).toMatchObject({ userMemory: false, projectMemory: true, knowledge: true });
    expect(retrievals).toBe(1);
    expect(review.agent.toolCallPermissions).toEqual([]);
    expect(review.memoryContext).toEqual({ project: false, user: false });
    expect(review.knowledgeContext).toBe('');
    expect(review.agencyContext).toContain('Current station: Review');
    expect(JSON.stringify(review.parsedPrompt ?? review.userPrompt)).not.toContain('editing procedure');
    expect(edit.agent.toolCallPermissions).toEqual(permissions);
    expect(edit.memoryContext).toEqual({ project: true, user: false });
    expect(edit.knowledgeContext).toBe('linked knowledge');
    expect(JSON.stringify(edit.parsedPrompt ?? edit.userPrompt)).toContain('editing procedure');
    if (type === 'acp') {
      expect(review.skills).toEqual([]);
      expect(review.permittedMcps).toEqual([]);
      expect(edit.skills).toEqual([skill]);
      expect(edit.permittedMcps[0].name).toBe('render');
    }
  });
}

describe('GenerateTaskStepMessageUseCase', () => {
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

    it('extracts optional observations, artifacts, and verification fields from correlated send_task stream parts', async () => {
      let capturedAgencyContext = '';
      const runUseCase = Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
        logger: { info() {}, warn() {}, error() {} },
        fallbackContinuation: new FallbackContinuationService(),
        resolveStepContext: async () => ({
          id: 'step-draft',
          name: 'Draft',
          description: 'Draft proposal',
          agentId: 'agent-1',
          agencyId: 'line-1',
          allowedNextStepIds: ['step-review'],
          finalStepId: 'step-final',
          failStepId: 'step-fail',
          agencyWorkflow: {
            name: 'DocLine',
            description: 'Author and review docs',
            members: [
              { stepId: 'step-research', stepName: 'Research', stepDescription: 'Gather facts', agentName: 'Researcher', allowedNextStepIds: ['step-draft'] },
              { stepId: 'step-draft', stepName: 'Draft', stepDescription: 'Draft proposal', agentName: 'Writer', allowedNextStepIds: ['step-review'] },
              { stepId: 'step-review', stepName: 'Review', stepDescription: 'Check quality', agentName: 'Reviewer', allowedNextStepIds: ['step-final'] },
            ],
          },
        }),
        agentService: {
          queryAgentById: async () => ({
            id: 'agent-1',
            name: 'Writer',
            systemPrompt: 'Write clearly.',
            model: { id: 'm-1', name: 'test-model' },
            resolvedExecutionSequence: [{ type: 'model', entity: { id: 'm-1', name: 'test-model' } }],
          }),
        },
        capabilityResolver: { resolve: async () => ({ skills: [], toolPermissions: [] }) },
        promptDirectiveResolver: { resolve: async (prompt: string) => ({ prompt, originalPrompt: prompt, parts: [] }) },
        localAttachmentResolver: { resolve: async () => [] },
        userSettingsService: { getOrCreateDefault: async () => ({ defaultTimeout: 30_000 }) },
        userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
        memoryContext: { buildContext: async () => ({}) },
        messageStream: { publishTaskChunk() {} },
        streamIdlePauseTracker: { observeStreamChunk() {}, clear() {} },
        acpUserPromptCoordinator: { hasPending: () => false },
        streamCollector: {
          collect: async (stream: AsyncGenerator<any, any, unknown>, onChunk: (chunk: any) => Promise<void>) => {
            while (true) {
              const step = await stream.next();
              if (step.done) return step.value;
              await onChunk(step.value);
            }
          },
        },
        aiContract: {
          generateStream: async function* (params: any) {
            capturedAgencyContext = params.agencyContext;
            const call = {
              type: 'tool-call',
              toolCallId: 'tc-1',
              toolName: 'send_task',
              input: {
                instruction: 'Review the draft.',
                targetStepId: 'Review',
                observations: 'Drafted all 3 sections.',
                artifacts: ['docs/spec.md', 'docs/spec.md', '  '],
                verification: 'Spellcheck passed',
              },
            };
            const result = { type: 'tool-result', toolCallId: 'tc-1', toolName: 'send_task', output: { success: true, targetStepId: 'step-review' } };
            yield call;
            yield result;
            return { text: 'Handed off.', streamParts: [call, result] };
          },
        },
        messagesRepository: {
          createUserTaskMessage: async () => ({ id: 'u-1', role: 'user' }),
          createAssistantTaskMessage: async () => ({ id: 'a-1', role: 'assistant' }),
          updateMessage: async () => {},
        },
      }) as GenerateTaskStepMessageUseCase;

      const output = await runUseCase.execute({
        taskId: 'task-1',
        stepId: 'step-draft',
        input: 'Start drafting',
        completionMode: 'handoff',
        stepAttempt: 1,
        stepMaxAttempts: 1,
        entryStepId: 'step-research',
        resolveStepExecutions: async () => [
          {
            stepId: 'step-research',
            stepName: 'Research',
            status: 'completed',
            attempt: 1,
            input: 'topic',
            output: 'raw notes',
            observations: 'Found 3 key references',
            artifacts: ['refs.md'],
          },
        ],
      });

      expect(capturedAgencyContext).toContain('<line_context>');
      expect(capturedAgencyContext).toContain('2. Draft [YOU ARE HERE]');
      expect(capturedAgencyContext).toContain('- Research: Found 3 key references | artifacts: refs.md');
      expect(output.sendTasks).toEqual([
        {
          instruction: 'Review the draft.',
          targetStepId: 'Review',
          label: null,
          observations: 'Drafted all 3 sections.',
          artifacts: ['docs/spec.md'],
          verification: 'Spellcheck passed',
        },
      ]);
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

it('skips interactive prompt directive and inline-file parsing on previous-step-output station handoffs containing @ts-ignore and relative paths', async () => {
  let resolverCalled = false;
  let parserCalled = false;
  let capturedPromptParts: unknown[] = [];
  const stopAfterPersist = new Error('STOP_AFTER_PERSIST');
  const useCase = Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
    logger: { info() {}, warn() {}, error() {} },
    fallbackContinuation: new FallbackContinuationService(),
    resolveStepContext: async () => ({ id: 'step-2', name: 'Validator', agentId: 'agent-2' }),
    agentService: { queryAgentById: async () => ({ id: 'agent-2', resolvedExecutionSequence: [] }) },
    promptDirectiveResolver: {
      resolve: async () => {
        resolverCalled = true;
        throw new Error('Invalid path — ENOENT: ts-ignore');
      },
    },
    localAttachmentResolver: { resolve: async () => [] },
    userSettingsService: { getOrCreateDefault: async () => ({}) },
    userPromptParser: {
      parse: () => {
        parserCalled = true;
        return [];
      },
    },
    messagesRepository: {
      createUserTaskMessage: async (_taskId: string, _stepId: string | null, parts: unknown[]) => {
        capturedPromptParts = parts;
        throw stopAfterPersist;
      },
    },
  }) as GenerateTaskStepMessageUseCase;

  const handoff = '<workspace_evidence>\n// @ts-ignore\n@Injectable()\nimport "../ir/backend.dto";\n</workspace_evidence>';
  await expect(
    useCase.execute({
      taskId: 'task-1',
      agentId: 'agent-2',
      input: handoff,
      inputSource: 'previous-step-output',
    }),
  ).rejects.toBe(stopAfterPersist);

  expect(resolverCalled).toBe(false);
  expect(parserCalled).toBe(false);
  expect(capturedPromptParts).toEqual([
    {
      type: 'text',
      text: expect.stringContaining('import "../ir/backend.dto";'),
    },
  ]);
  expect((capturedPromptParts[0] as { text: string }).text).toContain('@ts-ignore');
  expect((capturedPromptParts[0] as { text: string }).text).toContain('@Injectable()');
});
