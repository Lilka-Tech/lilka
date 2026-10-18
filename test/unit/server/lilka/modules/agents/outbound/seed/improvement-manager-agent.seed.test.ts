import { describe, expect, it, mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import { IMPROVEMENT_MANAGER_PROMPT_VERSION, IMPROVEMENT_MANAGER_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.prompt';
import {
  IMPROVEMENT_MANAGER_AGENT_DESCRIPTION,
  IMPROVEMENT_MANAGER_AGENT_ID,
  IMPROVEMENT_MANAGER_AGENT_NAME,
  ImprovementManagerAgentSeed,
  shouldMigrateImprovementManagerPrompt,
} from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

const previousNativePrompt = readFileSync(new URL('./fixtures/improvement-manager-v6.txt', import.meta.url), 'utf8');

function harness(initial: Record<string, any>[] = []) {
  const agents = initial.map((agent) => ({ ...agent }));
  const create = {
    execute: mock(async (agent: Record<string, any>) => {
      agents.push({ ...agent });
    }),
  };
  const update = {
    execute: mock(async (id: string, patch: Record<string, any>) => {
      Object.assign(agents.find((agent) => agent.id === id)!, patch);
    }),
  };
  const seed = new ImprovementManagerAgentSeed(
    { info: mock(() => undefined) } as any,
    { execute: mock(async () => agents) } as any,
    create as any,
    update as any,
  );
  return { seed, agents, create, update };
}

function nativeAgent(systemPrompt: string) {
  return {
    id: IMPROVEMENT_MANAGER_AGENT_ID,
    name: IMPROVEMENT_MANAGER_AGENT_NAME,
    description: IMPROVEMENT_MANAGER_AGENT_DESCRIPTION,
    type: AgentType.SYSTEM,
    systemPrompt,
  };
}

describe('ImprovementManagerAgentSeed domain skill upgrade', () => {
  it('creates the current system prompt once on fresh bootstrap', async () => {
    const { seed, agents, create, update } = harness();
    await seed.runBootstrap();
    await seed.runBootstrap();
    expect(create.execute).toHaveBeenCalledTimes(1);
    expect(agents[0]).toMatchObject(nativeAgent(IMPROVEMENT_MANAGER_SYSTEM_PROMPT));
    expect(update.execute).not.toHaveBeenCalled();
  });

  it('upgrades a previous native prompt once without changing other agent settings', async () => {
    const { seed, agents, update, create } = harness([{ ...nativeAgent(previousNativePrompt), temperature: 0.7, toolIds: ['custom-tool'] }]);
    await seed.runBootstrap();
    await seed.runBootstrap();
    expect(update.execute).toHaveBeenCalledTimes(1);
    expect(update.execute).toHaveBeenCalledWith(
      IMPROVEMENT_MANAGER_AGENT_ID,
      { systemPrompt: IMPROVEMENT_MANAGER_SYSTEM_PROMPT },
      { nativeIdentityMigration: true },
    );
    expect(agents[0]).toMatchObject({ temperature: 0.7, toolIds: ['custom-tool'] });
    expect(create.execute).not.toHaveBeenCalled();
  });

  it('preserves customized prompts while migrating native identity metadata', async () => {
    const custom = 'Review our support workflow using our custom escalation criteria.';
    const { seed, agents, update } = harness([{ ...nativeAgent(custom), id: 'legacy-id', type: AgentType.INTERNAL, description: 'custom description' }]);
    await seed.runBootstrap();
    await seed.runBootstrap();
    expect(update.execute).toHaveBeenCalledTimes(1);
    expect(update.execute.mock.calls[0][1]).not.toHaveProperty('systemPrompt');
    expect(agents[0].systemPrompt).toBe(custom);
  });

  it('recognizes current prompts, previous native prompts, and incomplete custom markers', () => {
    expect(IMPROVEMENT_MANAGER_PROMPT_VERSION).toBe('2026-10-18.domain-skills.v7');
    expect(shouldMigrateImprovementManagerPrompt(IMPROVEMENT_MANAGER_SYSTEM_PROMPT)).toBe(false);
    expect(shouldMigrateImprovementManagerPrompt(previousNativePrompt)).toBe(true);
    expect(shouldMigrateImprovementManagerPrompt(`${previousNativePrompt}\nCustom escalation rules`)).toBe(false);
    expect(shouldMigrateImprovementManagerPrompt(previousNativePrompt.replace('Your primary objective', 'Our custom primary objective'))).toBe(false);
    expect(shouldMigrateImprovementManagerPrompt('You are the Improvement Manager, Lilka. My custom rules.')).toBe(false);
    expect(shouldMigrateImprovementManagerPrompt(null)).toBe(true);
    expect(shouldMigrateImprovementManagerPrompt('   ')).toBe(true);
  });
});
