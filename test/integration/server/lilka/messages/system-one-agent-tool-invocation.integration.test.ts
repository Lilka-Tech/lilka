import { describe, expect, it } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { AdvisorExecutorContract } from '@/server/lilka/messages/domain/contracts/advisor-executor.contract';
import type { SubagentExecutorContract } from '@/server/lilka/messages/domain/contracts/subagent-executor.contract';
import { AgentToolInvocationAdapter } from '@/server/lilka/messages/outbound/adapters/agent-tool-invocation.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';

const agent = { id: 'parent' } as AgentEntity;
const model = { id: 'engine' } as ModelEntity;
const userSettings = {} as UserSettingsEntity;

describe('shared Agent Tool invocation', () => {
  it('runs the bound advisor with parent correlation and child depth', async () => {
    let actual: unknown;
    const advisors = {
      // biome-ignore lint/correctness/useYield: fixture returns only the terminal Agent result
      async *consultAdvisorStream(params: unknown) {
        actual = params;
        return { text: 'NestJS 11' };
      },
    } as AdvisorExecutorContract;
    const bridge = new AgentToolInvocationAdapter(advisors, {} as SubagentExecutorContract);
    const stream = bridge.invoke({
      toolName: 'ask_advisor_backend',
      input: { question: 'Which version?' },
      agent,
      model,
      userSettings,
      executionContext: { generationRunId: 'run-1', currentDepth: 1 },
      advisorBindings: { ask_advisor_backend: { advisorAgentId: 'child', advisorName: 'Backend' } },
    });
    expect((await stream.next()).value).toEqual({ text: 'NestJS 11' });
    expect(actual).toMatchObject({
      callerAgent: agent,
      advisorRef: { id: 'child' },
      question: 'Which version?',
      depth: 2,
      executionContext: { generationRunId: 'run-1' },
    });
  });

  it('denies an advisor that is no longer bound', async () => {
    const bridge = new AgentToolInvocationAdapter({} as AdvisorExecutorContract, {} as SubagentExecutorContract);
    const stream = bridge.invoke({ toolName: 'ask_advisor_backend', input: { question: 'Version?' }, agent, model, userSettings, advisorBindings: {} });
    expect((await stream.next()).value).toEqual({ text: 'Error: advisor tool "ask_advisor_backend" is not available for this agent.' });
  });

  it('uses the child Agent executor and carries its own context', async () => {
    let actual: unknown;
    const children = {
      // biome-ignore lint/correctness/useYield: fixture returns only the terminal Agent result
      async *executeSubagentStream(params: unknown) {
        actual = params;
        return { text: 'done' };
      },
    } as SubagentExecutorContract;
    const bridge = new AgentToolInvocationAdapter({} as AdvisorExecutorContract, children);
    const stream = bridge.invoke({
      toolName: 'spawn_subagent',
      input: { prompt: 'Inspect package.json', systemPrompt: 'Read only' },
      agent,
      model,
      userSettings,
      executionContext: { parentAgentId: 'parent', generationRunId: 'run-1', currentDepth: 0 },
    });
    expect((await stream.next()).value).toEqual({ text: 'done' });
    expect(actual).toMatchObject({
      parentAgent: agent,
      model,
      prompt: 'Inspect package.json',
      systemPrompt: 'Read only',
      depth: 1,
      executionContext: { parentAgentId: 'parent', generationRunId: 'run-1' },
    });
  });
});
