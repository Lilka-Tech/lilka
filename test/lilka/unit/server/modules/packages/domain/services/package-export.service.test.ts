import { describe, expect, it } from 'bun:test';
import { PackageExportService } from '@/server/modules/lilka/packages/domain/services/package-export.service';

function makeMockAgencyRepo() {
  const agencies: Record<string, any> = {
    'agency-1': {
      id: 'agency-1',
      name: 'My Agency',
      description: 'A workflow',
      outputFormat: 'md',
      enableDirectChat: false,
      outputPath: '/local/path',
      triggerFolder: '/watch/path',
      steps: [
        {
          id: 'step-1',
          name: 'Step 1',
          description: 'First',
          order: 0,
          isQualityGate: false,
          maxRetries: 3,
          numberOfReexecutions: null,
          agent: {
            id: 'agent-1',
            name: 'Agent A',
            description: 'An agent',
            systemPrompt: 'You help',
            temperature: 0.7,
            maxTokens: null,
            topP: null,
            presencePenalty: null,
            frequencyPenalty: null,
            model: {
              id: 'model-1',
              name: 'gpt-4o',
              provider: { id: 'p1', name: 'openai' },
            },
            toolPermissions: [
              { toolId: 't1', needsApproval: false, tool: { id: 't1', name: 'read_file' } },
            ],
            skills: [
              {
                id: 'skill-1',
                name: 'Coding',
                description: 'Code skill',
                group: { id: 'g1', name: 'Dev' },
                files: [{ id: 'f1', path: 'SKILL.md', content: '# Coding' }],
              },
            ],
          },
          subAgency: null,
          returnToStep: null,
          parent: null,
          parallelChildren: [],
        },
      ],
    },
  };

  return {
    findOne: async ({ where }: any) => agencies[where.id] ?? null,
  } as any;
}

function makeMockAgentRepo() {
  const agents: Record<string, any> = {
    'agent-1': {
      id: 'agent-1',
      name: 'Agent A',
      description: 'An agent',
      systemPrompt: 'You help',
      temperature: 0.7,
      maxTokens: null,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      model: { id: 'model-1', name: 'gpt-4o', provider: { id: 'p1', name: 'openai' } },
      toolPermissions: [],
      skills: [],
    },
  };

  return {
    findOne: async ({ where }: any) => agents[where.id] ?? null,
  } as any;
}

function makeMockSkillRepo() {
  const skills: Record<string, any> = {
    'skill-1': {
      id: 'skill-1',
      name: 'Coding',
      description: 'Code skill',
      group: null,
      files: [{ id: 'f1', path: 'SKILL.md', content: '# Coding' }],
    },
  };

  return {
    findOne: async ({ where }: any) => skills[where.id] ?? null,
  } as any;
}

function makeMockCommandRepo() {
  return {
    find: async () => [],
  } as any;
}

describe('PackageExportService', () => {
  it('exports an agency with all dependencies', async () => {
    const service = new PackageExportService(
      makeMockAgencyRepo(),
      makeMockAgentRepo(),
      makeMockSkillRepo(),
      makeMockCommandRepo(),
    );

    const result = await service.exportAgency('agency-1');

    expect(result.version).toBe('1.0');
    expect(result.type).toBe('agency');
    expect(result.exportedAt).toBeDefined();
    expect(result.agency).toBeDefined();
    expect(result.agency!.name).toBe('My Agency');
    expect(result.agency!.steps).toHaveLength(1);
    expect(result.agency!.steps[0].agentRef).toBe('Agent A');
    expect(result.agents).toHaveLength(1);
    expect(result.agents[0].name).toBe('Agent A');
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0].name).toBe('Coding');
    expect(result.agency).not.toHaveProperty('outputPath');
    expect(result.agency).not.toHaveProperty('triggerFolder');
  });

  it('deduplicates agents referenced by multiple steps', async () => {
    const agencyRepo = makeMockAgencyRepo();
    const agency = await agencyRepo.findOne({ where: { id: 'agency-1' } });
    agency.steps.push({
      ...agency.steps[0],
      id: 'step-2',
      name: 'Step 2',
      order: 1,
    });

    const service = new PackageExportService(
      agencyRepo,
      makeMockAgentRepo(),
      makeMockSkillRepo(),
      makeMockCommandRepo(),
    );

    const result = await service.exportAgency('agency-1');
    expect(result.agents).toHaveLength(1);
  });

  it('exports a standalone agent', async () => {
    const service = new PackageExportService(
      makeMockAgencyRepo(),
      makeMockAgentRepo(),
      makeMockSkillRepo(),
      makeMockCommandRepo(),
    );

    const result = await service.exportAgent('agent-1');

    expect(result.type).toBe('agent');
    expect(result.agent).toBeDefined();
    expect(result.agent!.name).toBe('Agent A');
    expect(result.agents).toHaveLength(0);
  });

  it('exports a standalone skill', async () => {
    const service = new PackageExportService(
      makeMockAgencyRepo(),
      makeMockAgentRepo(),
      makeMockSkillRepo(),
      makeMockCommandRepo(),
    );

    const result = await service.exportSkill('skill-1');

    expect(result.type).toBe('skill');
    expect(result.skill).toBeDefined();
    expect(result.skill!.name).toBe('Coding');
    expect(result.skill!.files).toHaveLength(1);
  });

  it('throws on non-existent entity', async () => {
    const service = new PackageExportService(
      makeMockAgencyRepo(),
      makeMockAgentRepo(),
      makeMockSkillRepo(),
      makeMockCommandRepo(),
    );

    expect(service.exportAgency('nonexistent')).rejects.toThrow();
  });
});
