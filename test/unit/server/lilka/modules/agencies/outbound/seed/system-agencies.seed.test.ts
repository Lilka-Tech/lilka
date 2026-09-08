import { describe, expect, it, mock } from 'bun:test';
import {
  isLegacyImprovementCronTrigger,
  MEMORY_EXTRACTION_AGENCY_ID,
  MEMORY_EXTRACTION_AGENCY_NAME,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  NOTIFICATION_STEP_NAME,
  SELF_IMPROVEMENT_AGENCY_ID,
  SELF_IMPROVEMENT_AGENCY_NAME,
  SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION,
  SystemAgenciesSeed,
} from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { IMPROVEMENT_MANAGER_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.prompt';
import { shouldMigrateImprovementManagerPrompt } from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.seed';
import { MEMORY_MANAGER_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { resolveUniqueConfiguredModelId, shouldMigrateMemoryManagerPrompt } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const DEFAULT_PROJECT_ID = '550e8400-e29b-41d4-a716-446655440010';

function createSystemSeed(options: { agencies?: any[]; triggers?: any[]; memorySteps?: any[] } = {}) {
  const agencies = [...(options.agencies ?? [])];
  const createAgency = mock(async (input: any) => {
    const created = { ...input, steps: [] };
    agencies.push(created);
    return created;
  });
  const createTrigger = mock(async (input: any) => input);
  const changeStatus = mock(async () => undefined);
  const deleteTrigger = mock(async () => undefined);
  const updateStep = mock(async () => undefined);
  const seed = new SystemAgenciesSeed(
    { info() {}, warn() {} } as never,
    { execute: async () => agencies } as never,
    { execute: createAgency } as never,
    {
      findSequenceByAgency: async (id: string) => (id === MEMORY_EXTRACTION_AGENCY_ID ? (options.memorySteps ?? []) : []),
      create: async (input: any) => ({ id: crypto.randomUUID(), ...input }),
      update: updateStep,
    } as never,
    { update: async () => undefined } as never,
    {
      execute: async () => [
        { id: 'memory-agent', name: 'Operational Memory Curator', type: AgentType.SYSTEM },
        { id: 'investigative-memory-agent', name: 'Investigative Memory Archivist', type: AgentType.SYSTEM },
        { id: 'improvement-agent', name: 'Improvement Manager', type: AgentType.SYSTEM },
      ],
    } as never,
    { execute: createTrigger } as never,
    { execute: async () => options.triggers ?? [] } as never,
    { execute: changeStatus } as never,
    { execute: deleteTrigger } as never,
    { execute: async () => ({ id: DEFAULT_PROJECT_ID }) } as never,
  );
  return { seed, createAgency, createTrigger, changeStatus, deleteTrigger, updateStep };
}

it('does not overwrite customized Memory Extraction steps at bootstrap', async () => {
  const custom = {
    id: 'custom-step',
    name: 'My curation',
    description: 'My evidence rules',
    agentId: 'custom-agent',
    maxRetries: 4,
    allowedNextStepIds: ['custom-next'],
  };
  const { seed, updateStep } = createSystemSeed({
    agencies: [{ id: MEMORY_EXTRACTION_AGENCY_ID, name: MEMORY_EXTRACTION_AGENCY_NAME, projectId: DEFAULT_PROJECT_ID }],
    memorySteps: [custom],
  });
  await seed.runBootstrap();
  await seed.runBootstrap();
  expect(updateStep).not.toHaveBeenCalledWith(expect.objectContaining({ id: custom.id }));
  expect(custom).toEqual({
    id: 'custom-step',
    name: 'My curation',
    description: 'My evidence rules',
    agentId: 'custom-agent',
    maxRetries: 4,
    allowedNextStepIds: ['custom-next'],
  });
});

describe('system agency notification steps', () => {
  it('defines a shared notification step name', () => {
    expect(NOTIFICATION_STEP_NAME).toBe('Inbox notification');
  });

  it('requires send_notification in memory notification step', () => {
    expect(MEMORY_NOTIFICATION_STEP_DESCRIPTION).toContain('send_notification');
  });

  it('requires send_notification in self improvement notification step', () => {
    expect(SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION).toContain('send_notification');
  });
});

describe('isLegacyImprovementCronTrigger', () => {
  it('matches active orphan improvement manager cron triggers', () => {
    expect(
      isLegacyImprovementCronTrigger({
        type: TriggerType.CRON,
        agencyId: null,
        name: 'Improvement Manager: Diariamente às 09:00',
        isActive: true,
      }),
    ).toBe(true);
  });

  it('ignores canonical self improvement cron triggers', () => {
    expect(
      isLegacyImprovementCronTrigger({
        type: TriggerType.CRON,
        agencyId: 'agency-id',
        name: 'Self Improvement (daily)',
        isActive: true,
      }),
    ).toBe(false);
  });
});

describe('SystemAgenciesSeed project isolation', () => {
  it('does not adopt a same-name agency owned by another project', async () => {
    const { seed, createAgency } = createSystemSeed({
      agencies: [
        { id: 'foreign-memory', name: MEMORY_EXTRACTION_AGENCY_NAME, projectId: 'foreign-project' },
        { id: 'foreign-improvement', name: SELF_IMPROVEMENT_AGENCY_NAME, projectId: 'foreign-project' },
      ],
    });

    await seed.runBootstrap();

    expect(createAgency).toHaveBeenCalledTimes(2);
    expect(createAgency).toHaveBeenCalledWith(expect.objectContaining({ id: MEMORY_EXTRACTION_AGENCY_ID, projectId: DEFAULT_PROJECT_ID }));
    expect(createAgency).toHaveBeenCalledWith(expect.objectContaining({ id: SELF_IMPROVEMENT_AGENCY_ID, projectId: DEFAULT_PROJECT_ID }));
  });

  it('removes the legacy seeded memory cron even when it is paused', async () => {
    const agency = { id: MEMORY_EXTRACTION_AGENCY_ID, name: MEMORY_EXTRACTION_AGENCY_NAME, projectId: DEFAULT_PROJECT_ID };
    const paused = { id: 'paused-trigger', type: TriggerType.CRON, agencyId: agency.id, name: 'Memory Extraction (daily)', isActive: false };
    const { seed, createTrigger, changeStatus, deleteTrigger } = createSystemSeed({ agencies: [agency], triggers: [paused] });

    await seed.runBootstrap();

    expect(createTrigger).not.toHaveBeenCalledWith(expect.objectContaining({ agencyId: agency.id }));
    expect(changeStatus).not.toHaveBeenCalledWith(DEFAULT_PROJECT_ID, paused.id, true);
    expect(deleteTrigger).toHaveBeenCalledWith(DEFAULT_PROJECT_ID, paused.id);
  });
});

describe('shouldMigrateMemoryManagerPrompt', () => {
  it('preserves populated legacy prompts for explicit review', () => {
    expect(
      shouldMigrateMemoryManagerPrompt(
        'You are the Memory Manager, a system agent responsible for organizing, maintaining, and extracting memories in the Lilka workspace.\n## Core Mandate: Multi-Level Replication\n## Memory Judgment Model',
      ),
    ).toBe(false);
  });

  it('skips prompts already on the current system-owned version', () => {
    expect(shouldMigrateMemoryManagerPrompt(`Some prompt content\n${MEMORY_MANAGER_PROMPT_VERSION}`)).toBe(false);
  });

  it('preserves customized prompts; security boundaries are enforced outside their text', () => {
    expect(shouldMigrateMemoryManagerPrompt('Custom memory prompt without the system-owned version')).toBe(false);
    expect(shouldMigrateMemoryManagerPrompt('  ')).toBe(true);
  });
});

describe('resolveUniqueConfiguredModelId', () => {
  it('bootstraps Memory Manager only when one unambiguous configured model exists', () => {
    expect(resolveUniqueConfiguredModelId([{ model: null }, { model: { id: 'model-1' } }, { model: { id: 'model-1' } }])).toBe('model-1');
    expect(resolveUniqueConfiguredModelId([{ model: { id: 'model-1' } }, { model: { id: 'model-2' } }])).toBeNull();
    expect(resolveUniqueConfiguredModelId([{ model: null }])).toBeNull();
  });
});

describe('shouldMigrateImprovementManagerPrompt', () => {
  it('migrates legacy improvement manager prompts', () => {
    expect(
      shouldMigrateImprovementManagerPrompt(
        'You are the Improvement Manager, Lilka\n## Core Philosophy: The Skill-First Architecture\n## The Evidence Standard: Zero-Speculation',
      ),
    ).toBe(true);
  });

  it('skips prompts already on the inbox notification version', () => {
    expect(shouldMigrateImprovementManagerPrompt(`Some prompt content\n${IMPROVEMENT_MANAGER_PROMPT_VERSION}`)).toBe(false);
  });
});
