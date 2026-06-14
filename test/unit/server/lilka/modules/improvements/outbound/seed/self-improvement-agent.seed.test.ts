import { describe, expect, it, mock } from 'bun:test';
import { IMPROVEMENT_MANAGER_PROMPT_VERSION, IMPROVEMENT_MANAGER_SYSTEM_PROMPT } from '@/server/lilka/improvements/outbound/seed/self-improvement-agent.prompt';
import {
  IMPROVEMENT_MANAGER_AGENT_NAME,
  SelfImprovementAgentSeed,
  shouldMigrateImprovementManagerPrompt,
} from '@/server/lilka/improvements/outbound/seed/self-improvement-agent.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function makeSeed(existingAgents: any[]) {
  const queryAgentsUseCase = {
    execute: mock(async () => existingAgents),
  };
  const createAgentUseCase = {
    execute: mock(async () => undefined),
  };
  const updateAgentUseCase = {
    execute: mock(async () => undefined),
  };
  const seed = new SelfImprovementAgentSeed(createPinoLoggerMock() as any, queryAgentsUseCase as any, createAgentUseCase as any, updateAgentUseCase as any);
  return { seed, createAgentUseCase, updateAgentUseCase };
}

describe('SelfImprovementAgentSeed', () => {
  it('migrates persisted legacy Self-Improvement prompts to the mature Improvement Manager prompt', async () => {
    const { seed, createAgentUseCase, updateAgentUseCase } = makeSeed([
      {
        id: 'agent-legacy',
        name: IMPROVEMENT_MANAGER_AGENT_NAME,
        type: AgentType.SYSTEM,
        systemPrompt: 'You are a Self-Improvement evaluator agent. - Prefer creating memories for small lessons.',
      },
    ]);

    await seed.onApplicationBootstrap();

    expect(updateAgentUseCase.execute).toHaveBeenCalledWith(
      'agent-legacy',
      expect.objectContaining({
        systemPrompt: IMPROVEMENT_MANAGER_SYSTEM_PROMPT,
      }),
    );
    expect(createAgentUseCase.execute).not.toHaveBeenCalled();
  });

  it('preserves unknown manually edited prompts that are not managed legacy prompts', async () => {
    const manualPrompt = 'Custom local Improvement Manager prompt with private operator instructions.';
    const { seed, createAgentUseCase, updateAgentUseCase } = makeSeed([
      {
        id: 'agent-manual',
        name: IMPROVEMENT_MANAGER_AGENT_NAME,
        type: AgentType.SYSTEM,
        systemPrompt: manualPrompt,
      },
    ]);

    await seed.onApplicationBootstrap();

    expect(updateAgentUseCase.execute).not.toHaveBeenCalled();
    expect(createAgentUseCase.execute).not.toHaveBeenCalled();
  });

  it('recognizes prompt migration boundaries', () => {
    expect(shouldMigrateImprovementManagerPrompt(null)).toBe(true);
    expect(shouldMigrateImprovementManagerPrompt(`Prompt version: ${IMPROVEMENT_MANAGER_PROMPT_VERSION}`)).toBe(false);
    expect(shouldMigrateImprovementManagerPrompt('You are a Self-Improvement evaluator agent.')).toBe(true);
    expect(
      shouldMigrateImprovementManagerPrompt(
        [
          "You are the Improvement Manager, Lilka's system agent",
          '## Skill Lifecycle Rule',
          'Every concrete work type should become skill-backed behavior.',
        ].join('\n'),
      ),
    ).toBe(true);
    expect(shouldMigrateImprovementManagerPrompt('Custom prompt')).toBe(false);
  });
});
