import { describe, expect, it } from 'bun:test';
import { EffectiveHookPlanResolver } from '@/server/lilka/hooks/application/planning/effective-hook-plan-resolver';
import {
  LILKAGENT_MEMORY_EXTRACTION_CONDITION,
  LILKAGENT_PROJECT_IMPROVEMENT_CONDITION,
  LILKAGENT_TOOL_FAILURE_CONDITION,
  LILKAGENT_USER_IMPROVEMENT_CONDITION,
} from '@/server/lilka/hooks/domain/services/lilkagent-default-hook-conditions';

const resolver = new EffectiveHookPlanResolver();

function matches(condition: typeof LILKAGENT_MEMORY_EXTRACTION_CONDITION, metadata: Record<string, unknown>) {
  const plan = resolver.resolve({
    event: 'agent_message_after',
    owners: { user: 'u', project: 'p', agent: 'a' },
    metadata,
    definitions: [
      {
        id: 'def',
        ownerType: 'agent',
        ownerId: 'a',
        event: 'agent_message_after',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition,
        revision: 1,
        actions: [
          {
            id: 'act',
            enabled: true,
            order: 0,
            revision: 1,
            condition: null,
            config: { kind: 'transform' },
            failurePolicy: { kind: 'continue' },
          },
        ],
      },
    ],
  });
  return plan.definitions[0]?.actions[0]?.applicable === true;
}

describe('lilkagent default hook conditions', () => {
  it('skips memory extraction before the first user message', () => {
    expect(
      matches(LILKAGENT_MEMORY_EXTRACTION_CONDITION, {
        trigger: { kind: 'conversation' },
        conversation: { userMessageCount: 0, toolErrorCount: 0 },
      }),
    ).toBe(false);
    expect(
      matches(LILKAGENT_MEMORY_EXTRACTION_CONDITION, {
        trigger: { kind: 'conversation' },
        conversation: { userMessageCount: 1, toolErrorCount: 0 },
      }),
    ).toBe(true);
  });

  it('allows an explicit method from a single calm user message', () => {
    const meta = (userMessageCount: number, toolErrorCount: number) => ({
      trigger: { kind: 'conversation' },
      conversation: { userMessageCount, toolErrorCount },
    });
    expect(matches(LILKAGENT_PROJECT_IMPROVEMENT_CONDITION, meta(0, 0))).toBe(false);
    expect(matches(LILKAGENT_PROJECT_IMPROVEMENT_CONDITION, meta(1, 0))).toBe(true);
    expect(matches(LILKAGENT_PROJECT_IMPROVEMENT_CONDITION, meta(2, 1))).toBe(true);
    expect(matches(LILKAGENT_PROJECT_IMPROVEMENT_CONDITION, meta(4, 0))).toBe(true);
  });

  it('runs user improvement only on calm multi-turn sessions', () => {
    const meta = (userMessageCount: number, toolErrorCount: number) => ({
      trigger: { kind: 'conversation' },
      conversation: { userMessageCount, toolErrorCount },
    });
    expect(matches(LILKAGENT_USER_IMPROVEMENT_CONDITION, meta(3, 0))).toBe(true);
    expect(matches(LILKAGENT_USER_IMPROVEMENT_CONDITION, meta(3, 1))).toBe(false);
  });

  it('matches tool failure hook metadata', () => {
    const plan = resolver.resolve({
      event: 'tool_calling_error',
      owners: { user: 'u', project: 'p', agent: 'a' },
      metadata: {
        trigger: { kind: 'conversation' },
        tool: { name: 'run_shell', status: 'error' },
        conversation: { userMessageCount: 2, toolErrorCount: 1 },
      },
      definitions: [
        {
          id: 'def',
          ownerType: 'agent',
          ownerId: 'a',
          event: 'tool_calling_error',
          resolution: 'compose',
          enabled: true,
          order: 0,
          condition: LILKAGENT_TOOL_FAILURE_CONDITION,
          revision: 1,
          actions: [{ id: 'act', enabled: true, order: 0, revision: 1, condition: null, config: {}, failurePolicy: { kind: 'continue' } }],
        },
      ],
    });
    expect(plan.definitions[0]?.actions[0]?.applicable).toBe(true);
  });
});
