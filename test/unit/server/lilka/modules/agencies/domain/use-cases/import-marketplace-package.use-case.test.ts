import { describe, expect, it } from 'bun:test';
import { CONTENT_PIPELINE_PACKAGE, GENERAL_ASSISTANT_PACKAGE } from '@/server/api/agency-catalog/outbound/seed/data/marketplace-seed-packages';
import { ImportMarketplacePackageUseCase } from '@/server/lilka/agencies/domain/use-cases/import-marketplace-package.use-case';

describe('ImportMarketplacePackageUseCase', () => {
  it('imports a marketplace agent package', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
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
    );

    const result = await useCase.execute({ packageJson: GENERAL_ASSISTANT_PACKAGE });

    expect(result.success).toBe(true);
    expect(result.type).toBe('agent');
    expect(result.agentId).toBe('agent-1');
    expect(createdAgents).toHaveLength(1);
    expect(createdAgents[0]?.name).toBe('General Assistant');
  });

  it('imports a marketplace agency package with steps', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    const createdSteps: Array<{ id: string; name: string; agencyId: string }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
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
    );

    const result = await useCase.execute({ packageJson: CONTENT_PIPELINE_PACKAGE });

    expect(result.success).toBe(true);
    expect(result.type).toBe('agency');
    expect(result.agencyId).toBe('agency-1');
    expect(createdAgents).toHaveLength(1);
    expect(createdSteps).toHaveLength(2);
  });
});
