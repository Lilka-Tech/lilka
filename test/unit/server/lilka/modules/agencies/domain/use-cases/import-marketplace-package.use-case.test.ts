import { describe, expect, it } from 'bun:test';
import { ImportMarketplacePackageUseCase } from '@/server/lilka/agencies/domain/use-cases/import-marketplace-package.use-case';

const projectId = 'project-1';
const projectRepository = {
  findById: async (id: string) => ({ id, name: 'Test Project' }),
} as never;
const agencyRepository = {
  findByProjectId: async () => [],
  update: async () => ({}),
} as never;
const importInput = (packageJson: Record<string, unknown>) => ({ packageJson, projectId });

const testAgent = (name: string) => ({
  name,
  description: 'Test agent',
  systemPrompt: 'Help users.',
  temperature: 0.7,
  topP: 0.95,
  presencePenalty: null,
  frequencyPenalty: 0,
  modelRef: null,
  toolRefs: [],
  skillRefs: [],
});
const packageBase = { manifestVersion: '1.0', semver: '1.0.0', exportedAt: '2026-08-29T00:00:00.000Z', skills: [], commands: [] };
const GENERAL_ASSISTANT_PACKAGE = {
  ...packageBase,
  type: 'agent',
  entrypoint: { kind: 'agent', name: 'General Assistant' },
  agent: testAgent('General Assistant'),
  agents: [],
};
const CONTENT_PIPELINE_PACKAGE = {
  ...packageBase,
  type: 'agency',
  entrypoint: { kind: 'agency', name: 'Content Pipeline' },
  agency: {
    name: 'Content Pipeline',
    outputFormat: 'md',
    entryStepRef: 'Research Topic',
    steps: ['Research Topic', 'Deliver Content'].map((name, index, steps) => ({
      name,
      agentRef: 'General Assistant',
      nextStepRefs: index < steps.length - 1 ? [steps[index + 1]] : [],
    })),
  },
  agents: [testAgent('General Assistant')],
};
const taskStepNames = ['Gather Context', 'Plan Implementation', 'Implement Plan', 'Review Delivery'];
const TASK_DEVELOPMENT_PACKAGE = {
  ...packageBase,
  type: 'agency',
  entrypoint: { kind: 'agency', name: 'Task Development' },
  agency: {
    name: 'Task Development',
    outputFormat: 'md',
    entryStepRef: 'Gather Context',
    steps: taskStepNames.map((name, order) => ({
      name,
      agentRef: 'Task Development Agent',
      nextStepRefs: order < taskStepNames.length - 1 ? [taskStepNames[order + 1]] : undefined,
      returnToStepRef: name === 'Review Delivery' ? 'Plan Implementation' : null,
      stepKind: name === 'Review Delivery' ? 'quality_gate' : undefined,
    })),
  },
  agents: [testAgent('Task Development Agent')],
};

const terminalService = {
  ensureTerminalSteps: async () => ({ finalStep: { id: 'final-step' }, failStep: { id: 'fail-step' } }),
  classifyTerminalStep: (step: { name: string; stepKind?: string }) =>
    step.stepKind === 'final' || step.name === 'Finalizado' ? 'final' : step.stepKind === 'fail' || step.name === 'Falha' ? 'fail' : null,
};

describe('ImportMarketplacePackageUseCase', () => {
  it('imports a marketplace agent package', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
      { execute: async () => [] } as never,
      {
        execute: async (input) => {
          const agent = { id: `agent-${createdAgents.length + 1}`, name: input.name as string };
          createdAgents.push(agent);
          return agent;
        },
      } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async (input) => ({ id: `step-${input.name}` }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const result = await useCase.execute(importInput(GENERAL_ASSISTANT_PACKAGE));

    expect(result.success).toBe(true);
    expect(result.type).toBe('agent');
    expect(result.agentId).toBe('agent-1');
    expect(createdAgents).toHaveLength(1);
    expect(createdAgents[0]?.name).toBe('General Assistant');
  });

  it('resolves marketplace toolRefs into agent permissions', async () => {
    let createdInput: Record<string, unknown> | undefined;
    const migrationPackage = {
      ...GENERAL_ASSISTANT_PACKAGE,
      agent: { ...testAgent('Migration Assistant'), toolRefs: ['discover_agent_migration_sources', 'create_skill'] },
      entrypoint: { kind: 'agent', name: 'Migration Assistant' },
    };
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      {
        execute: async (input) => {
          createdInput = input as Record<string, unknown>;
          return { id: 'migration-agent', name: 'Migration Assistant' };
        },
      } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async () => ({ id: 'step-1' }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      {
        findOne: async ({ where }: { where: { name: string } }) => ({ id: `tool-${where.name}`, name: where.name }),
      } as never,
      agencyRepository,
      projectRepository,
    );

    await useCase.execute(importInput(migrationPackage));

    expect(createdInput?.toolCallPermissions).toEqual([
      { kind: 'tool', toolId: 'tool-discover_agent_migration_sources' },
      { kind: 'tool', toolId: 'tool-create_skill' },
    ]);
  });

  it('imports a marketplace agency package with steps', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    const createdSteps: Array<{ id: string; name: string; agencyId: string }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
      { execute: async () => [] } as never,
      {
        execute: async (input) => {
          const agent = { id: `agent-${createdAgents.length + 1}`, name: input.name as string };
          createdAgents.push(agent);
          return agent;
        },
      } as never,
      {
        execute: async (input) => ({
          id: 'agency-1',
          name: input.name,
        }),
      } as never,
      {
        execute: async (input) => {
          const step = { id: `step-${createdSteps.length + 1}`, name: input.name, agencyId: input.agencyId as string };
          createdSteps.push(step);
          return step;
        },
      } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const result = await useCase.execute(importInput(CONTENT_PIPELINE_PACKAGE));

    expect(result.success).toBe(true);
    expect(result.type).toBe('agency');
    expect(result.agencyId).toBe('agency-1');
    expect(createdAgents).toHaveLength(1);
    expect(createdSteps).toHaveLength(2);
  });

  it('preserves the Task Development review gate and its route back to planning', async () => {
    const createdSteps: Array<{ id: string; name: string; stepKind?: string }> = [];
    const updates: Array<{ id: string; allowedNextStepIds?: string[] }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      { execute: async () => ({ id: 'task-development-agent', name: 'Task Development Agent' }) } as never,
      { execute: async () => ({ id: 'task-development-agency' }) } as never,
      {
        execute: async (input) => {
          const step = { id: `step-${createdSteps.length + 1}`, name: input.name as string, stepKind: input.stepKind as string | undefined };
          createdSteps.push(step);
          return step;
        },
      } as never,
      {
        execute: async (input) => {
          updates.push(input);
          return {};
        },
      } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const result = await useCase.execute(importInput(TASK_DEVELOPMENT_PACKAGE));

    expect(result.success).toBe(true);
    expect(createdSteps.map((step) => step.name)).toEqual(['Gather Context', 'Plan Implementation', 'Implement Plan', 'Review Delivery']);
    expect(createdSteps.at(-1)?.stepKind).toBe('quality_gate');
    expect(updates).toEqual([
      { id: 'step-1', allowedNextStepIds: ['step-2'] },
      { id: 'step-2', allowedNextStepIds: ['step-3'] },
      { id: 'step-3', allowedNextStepIds: ['step-4'] },
      { id: 'step-4', allowedNextStepIds: ['step-2'] },
    ]);
  });

  it('rejects legacy marketplace packages containing order', async () => {
    const createdSteps: any[] = [];
    const updates: any[] = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      {} as never,
      { execute: async () => ({ id: 'agency' }) } as never,
      {
        execute: async (input: any) => {
          const created = { ...input, id: 'work-id' };
          createdSteps.push(created);
          return created;
        },
      } as never,
      { execute: async (input: any) => updates.push(input) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    await expect(
      useCase.execute(
        importInput({
          type: 'agency',
          agency: {
            name: 'Legacy',
            steps: [
              { name: 'Finalizado', stepKind: 'final', order: 9_999 },
              { name: 'Work', stepKind: 'normal', order: 10_000, nextStepRefs: ['Finalizado'] },
            ],
          },
        }),
      ),
    ).rejects.toThrow(/order.*não é mais aceito/i);
    expect(createdSteps).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });
});
