import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentCompositionSeedService } from '@/server/lilka/agents/outbound/seed/agent-composition-seed.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { advisorToolName } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

const real = process.env.LILKA_COMPOSITION_REAL_LMSTUDIO === '1';
const modelName = process.env.LILKA_COGNITIVE_LMSTUDIO_MODEL ?? 'qwen/qwen3-4b';

describe(`COMP-01/03/04/07/08 installed compositions (${real ? 'actual LM Studio + Jev wire fixture' : 'deterministic HTTP fixtures'})`, () => {
  let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
  let agents: Awaited<ReturnType<AgentCompositionSeedService['install']>>['agents'];
  beforeAll(async () => {
    harness = await createPersistedRuntimeHarness({
      nativeTools: true,
      withProject: true,
      ...(real ? { model: { name: modelName, baseUrl: 'http://127.0.0.1:1234/v1' } } : {}),
    });
    if (!harness.projectId) throw new Error('Controlled project required');
    agents = (
      await harness.app.get(AgentCompositionSeedService).install({
        projectId: harness.projectId,
        decisionEngine: { kind: 'decision', id: harness.decision.id },
        generativeEngine: { kind: 'model', id: harness.model.id },
      })
    ).agents;
    harness.stub.options.choose = (id, question) => (id === 'routing_action' ? 'DONE' : Object.keys(question.criteria)[0]);
  }, 30_000);
  afterAll(async () => {
    await harness?.close();
  });

  async function run(agent: AgentEntity, prompt: string) {
    harness.stub.requests.length = 0;
    harness.stub.modelRequests.length = 0;
    const started = Date.now();
    const events: MessageStreamChunk[] = [];
    for await (const event of harness.app.get(GenerateConversationStreamUseCase).execute({
      agentId: agent.id,
      projectId: harness.projectId,
      userPrompt: prompt,
      abortSignal: AbortSignal.timeout(90_000),
    }))
      events.push(event);
    const created = events.find((event) => event.type === 'conversation-created');
    if (!created || created.type !== 'conversation-created') throw new Error('Conversation missing');
    const message = await harness.db.getRepository(MessageEntity).findOneByOrFail({
      conversationId: created.conversationId,
      role: MessageRole.ASSISTANT,
    });
    expect(message.lifecycleStatus).toBe('completed');
    const delegations = events.filter((event) => event.type === 'advisor-start').length;
    console.info(
      JSON.stringify({
        case: agent.name,
        boundary: real ? 'actual LM Studio + synthetic Jev' : 'HTTP fixtures',
        elapsedMs: Date.now() - started,
        decisionCalls: harness.stub.requests.length,
        generativeFixtureCalls: harness.stub.modelRequests.length,
        delegations,
      }),
    );
    return { message, events, delegations };
  }

  test('all four seeded primary engines complete a trivial interaction without automatic delegation', async () => {
    for (const key of ['system1Only', 'system1First', 'system2First', 'system2Only'] as const) {
      const result = await run(agents[key], 'No tools or other agents are needed. Complete directly; no action is required.');
      expect(result.delegations).toBe(0);
      if (key.startsWith('system1')) {
        const structured = JSON.parse(result.message.content);
        expect(structured.engine.provider).toBe('jev');
        expect(
          structured.outcomes.some(
            (outcome: { kind: string; selectedCandidateId?: string }) => outcome.kind === 'decision' && outcome.selectedCandidateId === 'DONE',
          ),
        ).toBe(true);
        expect(harness.stub.modelRequests).toHaveLength(0);
        expect(harness.stub.requests).toHaveLength(1);
      } else {
        expect(result.message.content.trim().length).toBeGreaterThan(0);
        expect(harness.stub.requests).toHaveLength(0);
      }
    }
  }, 190_000);

  test('consulting the configured decisor returns its evidence then resumes the generative principal', async () => {
    harness.stub.options.modelAdvisorCall = true;
    const result = await run(
      agents.system2First,
      'Consult the available decision advisor once to determine whether any action is required. Then use its result and finish with the exact text CONSULTATION_COMPLETE.',
    );
    expect(result.delegations).toBe(1);
    expect(harness.stub.requests).toHaveLength(1);
    if (real) expect(result.message.content).toContain('CONSULTATION_COMPLETE');
    else expect(harness.stub.modelRequests).toHaveLength(2);
    harness.stub.options.modelAdvisorCall = false;
  }, 100_000);

  test('decision principal invokes only its configured generative auxiliary and resumes control', async () => {
    harness.stub.options.choose = (id, question, request) => {
      if (id === 'routing_action') return request.state.artifacts?.some((artifact) => artifact.kind === 'tool') ? 'DONE' : 'INVOKE_TOOL';
      if (id === 'tool_choice')
        return Object.keys(question.criteria).find((candidate) => candidate.startsWith('tool:ask_')) ?? Object.keys(question.criteria)[0];
      return Object.keys(question.criteria)[0];
    };
    const result = await run(
      agents.system1First,
      'Use the configured generative auxiliary to reply with the token AUXILIARY_COMPLETE, then conclude the decision.',
    );
    expect(result.delegations).toBe(1);
    expect(harness.stub.requests.length).toBeGreaterThan(1);
    const output = JSON.parse(result.message.content);
    expect(output.engine.provider).toBe('jev');
    expect(JSON.stringify(output)).toContain(real ? 'AUXILIARY_COMPLETE' : 'Local model completed');
    if (!real) expect(harness.stub.modelRequests).toHaveLength(1);
    harness.stub.options.choose = (id, question) => (id === 'routing_action' ? 'DONE' : Object.keys(question.criteria)[0]);
  }, 100_000);

  test.skipIf(real)('explicitly permitted nested advisor returns to both callers, while the default grant stays a leaf', async () => {
    const parent = agents.system2Only;
    const assistant = agents.system2First;
    const decider = agents.system1Only;
    const deciderTool = advisorToolName(decider);
    const mutation = harness.app.get(UpdateAgentUseCase);
    await mutation.execute(parent.id, {
      toolCallPermissions: [
        {
          kind: ToolCallPermissionKind.ADVISOR,
          advisorAgentId: assistant.id,
          advisorPolicy: AdvisorPolicySchema.parse({
            permissions: { toolNames: [deciderTool] },
          }),
        },
        {
          kind: ToolCallPermissionKind.ADVISOR,
          advisorAgentId: decider.id,
          advisorPolicy: AdvisorPolicySchema.parse({}),
        },
      ],
    });
    harness.stub.options.modelAdvisorCall = true;
    harness.stub.options.modelAdvisorPreferredTool = advisorToolName(assistant);
    const result = await run(parent, 'Consult the configured intermediate assistant, which should evaluate with the authorized decision advisor.');
    expect(result.message.content).toContain('Local model completed');
    expect(harness.stub.requests).toHaveLength(1);
    expect(harness.stub.modelRequests).toHaveLength(4);
    expect(harness.stub.modelRequests[1].tools?.map((tool) => tool.function.name)).toEqual([deciderTool]);
    const nestedStart = result.events.find((event) => event.type === 'advisor-start' && event.advisorId === decider.id);
    expect(nestedStart).toMatchObject({
      type: 'advisor-start',
      callerAgentId: assistant.id,
      advisorId: decider.id,
      depth: 2,
      control: 'consult',
      input: expect.any(String),
      sharedContext: expect.any(String),
    });
    if (nestedStart?.type !== 'advisor-start') throw new Error('Nested advisor activity missing');
    expect(result.events.find((event) => event.type === 'advisor-done' && event.advisorSessionId === nestedStart.advisorSessionId)).toMatchObject({
      result: expect.any(String),
      controlOwnerId: assistant.id,
      control: 'consult',
    });
    await mutation.execute(parent.id, {
      toolCallPermissions: [
        {
          kind: ToolCallPermissionKind.ADVISOR,
          advisorAgentId: assistant.id,
          advisorPolicy: AdvisorPolicySchema.parse({}),
        },
        {
          kind: ToolCallPermissionKind.ADVISOR,
          advisorAgentId: decider.id,
          advisorPolicy: AdvisorPolicySchema.parse({}),
        },
      ],
    });
    await run(parent, 'Consult the assistant with default context and permissions.');
    expect(harness.stub.requests).toHaveLength(0);
    expect(harness.stub.modelRequests).toHaveLength(3);
    expect(harness.stub.modelRequests[1].tools ?? []).toEqual([]);
    harness.stub.options.modelAdvisorCall = false;
    harness.stub.options.modelAdvisorPreferredTool = undefined;
  });

  test('edited project runtime keeps seeded agent identity while changing effective loop engine', async () => {
    const original = agents.system1Only;
    const { applyCognitivePolicyToProjectBehaviors } = await import('../../../fixtures/cognitive-runtime/project-runtime-behaviors');
    const { createCognitivePreset } = await import('@/server/lilka/cognitive-runtime/domain/services/cognitive-policy');
    const { SystemBehaviorService } = await import('@/server/lilka/system-behaviors/application/services/system-behavior.service');
    const generativePolicy = createCognitivePreset(agents.system2Only.executionStrategy!, {
      generationEngines: [{ kind: 'model', id: harness.model.id }],
      decisionEngine: { kind: 'decision', id: harness.decision.id },
    });
    await applyCognitivePolicyToProjectBehaviors(harness.app.get(SystemBehaviorService), harness.projectId!, generativePolicy);
    const edited = await harness.app.get(UpdateAgentUseCase).execute(original.id, { name: original.name });
    expect(edited.cognitivePolicy).toBeNull();
    expect(edited.name).toBe(original.name);
    const result = await run(edited, 'Return exactly EDITED_COMPOSITION_COMPLETE. Do not use tools.');
    expect(harness.stub.requests).toHaveLength(0);
    if (real) expect(result.message.content).toContain('EDITED_COMPOSITION_COMPLETE');
    else expect(harness.stub.modelRequests).toHaveLength(1);
  }, 100_000);
});
