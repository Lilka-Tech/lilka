import { describe, expect, it } from 'bun:test';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { ImportPackageUseCase } from '@/server/lilka/packages/domain/use-cases/import-package.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const loggerMock = createPinoLoggerMock() as any;

function makeValidSkillPackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'skill', name: 'Imported Skill' },
    type: 'skill',
    exportedAt: new Date(),
    skill: {
      name: 'Imported Skill',
      description: 'A skill',
      groupName: 'Dev',
      files: [{ path: 'SKILL.md', content: '# Hello' }],
    },
    agents: [],
    skills: [],
    commands: [],
  };
}

function makeValidAgentPackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'agent', name: 'Imported Agent' },
    type: 'agent',
    exportedAt: new Date(),
    agent: {
      name: 'Imported Agent',
      description: 'An agent',
      systemPrompt: 'You help',
      temperature: 0.7,
      maxTokens: null,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      modelRef: { providerName: 'openai', modelName: 'gpt-4o' },
      toolRefs: [{ toolName: 'read_file' }],
      skillRefs: ['Dep Skill'],
    },
    agents: [],
    skills: [{ name: 'Dep Skill', description: 'Dep', groupName: null, files: [] }],
    commands: [{ name: 'Run', description: 'Run it', inputTemplate: null, agentRef: 'Imported Agent' }],
  };
}

function makeMocks() {
  let idCounter = 0;
  const nextId = () => `id-${++idCounter}`;

  const imported: {
    skills: string[];
    agents: Array<{ name: string; modelId: string | null; bindings: Array<{ sourceKind: string; localSkillId?: string | null; localMcpId?: string | null }> }>;
    agencies: string[];
    steps: string[];
    commands: Array<{ name: string; agentId: string }>;
  } = { skills: [], agents: [], agencies: [], steps: [], commands: [] };

  const skillImporter = {
    importSkill: async (_skill: any) => {
      const id = nextId();
      imported.skills.push(id);
      return { id };
    },
  } as any;

  const agentImporter = {
    importAgent: async (
      agent: any,
      _ctx: any,
      refs: { modelId: string | null; bindings: Array<{ sourceKind: string; localSkillId?: string | null; localMcpId?: string | null }> },
    ) => {
      const id = nextId();
      imported.agents.push({ name: agent.name, modelId: refs.modelId, bindings: refs.bindings });
      return { id };
    },
  } as any;

  const mcpImporter = {
    importMcp: async () => {
      const id = nextId();
      return { id };
    },
  } as any;

  const commandImporter = {
    importCommand: async (cmd: any, _ctx: any, refs: { agentId: string }) => {
      const id = nextId();
      imported.commands.push({ name: cmd.name, agentId: refs.agentId });
      return { id };
    },
  } as any;

  const agencyImporter = {
    importAgency: async () => {
      const id = nextId();
      imported.agencies.push(id);
      return { id };
    },
  } as any;

  const stepImporter = {
    importStep: async () => {
      const id = nextId();
      imported.steps.push(id);
      return { id };
    },
    linkReturnToStep: async () => {},
  } as any;

  const packageResource = {
    findAgencyForExport: async () => null,
    findAgentForExport: async () => null,
    findSkillForExport: async () => null,
    findCommandsByAgentNames: async () => [],
    findModelByNameWithProvider: async (name: string) => {
      if (name === 'gpt-4o') return { id: 'model-1', provider: { name: 'openai' } };
      return null;
    },
    findToolByName: async () => null,
  } as any;

  const validator = {
    validate: async () => ({ valid: true, compatible: true, errors: [], warnings: [] }),
  } as any;

  const dataSource = {
    transaction: async (fn: any) => fn({} as any),
  } as any;

  return { imported, validator, dataSource, packageResource, skillImporter, mcpImporter, agentImporter, commandImporter, agencyImporter, stepImporter };
}

function buildUseCase(m: ReturnType<typeof makeMocks>) {
  return new ImportPackageUseCase(
    loggerMock,
    m.dataSource,
    m.validator,
    m.packageResource,
    m.skillImporter,
    m.mcpImporter,
    m.agentImporter,
    m.commandImporter,
    m.agencyImporter,
    m.stepImporter,
  );
}

describe('ImportPackageUseCase', () => {
  it('imports a skill package', async () => {
    const m = makeMocks();
    const useCase = buildUseCase(m);

    const result = await useCase.execute(makeValidSkillPackage());

    expect(result.createdIds.skills).toHaveLength(1);
    expect(result.warnings).toHaveLength(0);
    expect(m.imported.skills).toHaveLength(1);
  });

  it('imports an agent package with dependencies', async () => {
    const m = makeMocks();
    const useCase = buildUseCase(m);

    const result = await useCase.execute(makeValidAgentPackage());

    expect(result.createdIds.agents).toHaveLength(1);
    expect(result.createdIds.skills).toHaveLength(1);
    expect(result.createdIds.commands).toHaveLength(1);
    expect(m.imported.agents[0].name).toBe('Imported Agent');
    expect(m.imported.agents[0].modelId).toBe('model-1');
    expect(m.imported.agents[0].bindings).toEqual([{ sourceKind: 'local_skill', localSkillId: 'id-1', localMcpId: null }]);
    expect(m.imported.commands[0].name).toBe('Run');
  });

  it('imports an MCP package', async () => {
    const m = makeMocks();
    const useCase = buildUseCase(m);

    const result = await useCase.execute({
      manifestVersion: '1.0',
      semver: '1.0.0',
      entrypoint: { kind: 'mcp', name: 'github' },
      type: 'mcp',
      exportedAt: new Date(),
      mcp: {
        name: 'github',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        url: null,
        envTemplate: { GITHUB_TOKEN: '' },
      },
      agents: [],
      skills: [],
      commands: [],
    } as LilkaPackage);

    expect(result.createdIds.mcps).toHaveLength(1);
  });

  it('propagates validator warnings', async () => {
    const m = makeMocks();
    m.validator.validate = async () => ({
      valid: true,
      compatible: false,
      errors: [],
      warnings: ['Agent uses unknown model'],
    });
    const useCase = buildUseCase(m);

    const result = await useCase.execute(makeValidAgentPackage());
    expect(result.warnings).toContain('Agent uses unknown model');
  });

  it('rejects invalid package', async () => {
    const m = makeMocks();
    m.validator.validate = async () => ({
      valid: false,
      compatible: false,
      errors: ['Broken ref'],
      warnings: [],
    });
    const useCase = buildUseCase(m);

    expect(useCase.execute(makeValidSkillPackage())).rejects.toThrow('Broken ref');
  });

  it('resolves modelId to null when provider mismatch', async () => {
    const m = makeMocks();
    m.packageResource.findModelByNameWithProvider = async () => ({ id: 'model-1', provider: { name: 'anthropic' } });
    const useCase = buildUseCase(m);

    await useCase.execute(makeValidAgentPackage());
    expect(m.imported.agents[0].modelId).toBeNull();
  });
});
