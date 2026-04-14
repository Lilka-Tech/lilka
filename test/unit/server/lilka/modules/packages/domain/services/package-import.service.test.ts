import { describe, expect, it } from 'bun:test';
import { NameResolverService } from '@/server/lilka/packages/domain/services/name-resolver.service';
import { PackageImportService } from '@/server/lilka/packages/domain/services/package-import.service';
import { PackageImportMapper } from '@/server/lilka/packages/outbound/mappers/package-import.mapper';

function makeValidSkillPackage() {
  return {
    version: '1.0' as const,
    type: 'skill' as const,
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

function makeValidAgentPackage() {
  return {
    version: '1.0' as const,
    type: 'agent' as const,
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
      toolRefs: [{ toolName: 'read_file', needsApproval: false }],
      skillRefs: ['Dep Skill'],
    },
    agents: [],
    skills: [{ name: 'Dep Skill', description: 'Dep', groupName: null, files: [] }],
    commands: [
      { name: 'Run', description: 'Run it', inputTemplate: null, agentRef: 'Imported Agent' },
    ],
  };
}

function makeMockRepos() {
  const created: Record<string, any[]> = {
    skills: [],
    skillFiles: [],
    skillGroups: [],
    agents: [],
    agencies: [],
    steps: [],
    commands: [],
    toolPermissions: [],
  };

  let idCounter = 0;
  const nextId = () => `id-${++idCounter}`;

  const skillGroupRepo = {
    findOne: async ({ where }: any) => {
      return created.skillGroups.find((g) => g.name === where.name) ?? null;
    },
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.skillGroups.push(data);
      return data;
    },
  } as any;

  const skillRepo = {
    findOne: async ({ where }: any) => {
      return created.skills.find((s) => s.name === where.name) ?? null;
    },
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.skills.push(data);
      return data;
    },
  } as any;

  const skillFileRepo = {
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.skillFiles.push(data);
      return data;
    },
  } as any;

  const agentRepo = {
    findOne: async ({ where }: any) => {
      return created.agents.find((a) => a.name === where.name) ?? null;
    },
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.agents.push(data);
      return data;
    },
  } as any;

  const agencyRepo = {
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.agencies.push(data);
      return data;
    },
  } as any;

  const stepRepo = {
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.steps.push(data);
      return data;
    },
    update: async () => {},
  } as any;

  const commandRepo = {
    create: (data: any) => ({ ...data, id: nextId() }),
    save: async (data: any) => {
      created.commands.push(data);
      return data;
    },
  } as any;

  const toolPermissionRepo = {
    create: (data: any) => data,
    save: async (data: any) => {
      created.toolPermissions.push(data);
      return data;
    },
  } as any;

  const mockPackagesRepository = {
    findModelByNameWithProvider: async (name: string) => {
      if (name === 'gpt-4o') return { id: 'model-1', provider: { name: 'openai' } };
      return null;
    },
    findToolByName: async (name: string) => {
      if (name === 'read_file') return { id: 'tool-1' };
      return null;
    },
  } as any;

  const mockValidator = {
    validate: async () => ({ valid: true, compatible: true, errors: [], warnings: [] }),
  } as any;

  // The import service uses DataSource.transaction which provides an EntityManager.
  // We mock it so that manager.getRepository(Entity) returns the right mock repo.
  // The Entity classes have a .name property in TypeORM at runtime.
  const repoMap: Record<string, any> = {
    SkillGroupEntity: skillGroupRepo,
    SkillEntity: skillRepo,
    SkillFileEntity: skillFileRepo,
    AgentEntity: agentRepo,
    AgencyEntity: agencyRepo,
    StepEntity: stepRepo,
    CommandEntity: commandRepo,
    AgentToolPermissionEntity: toolPermissionRepo,
  };

  const mockDataSource = {
    transaction: async (fn: any) =>
      fn({
        getRepository: (entity: any) => {
          // entity is the class itself — its .name gives us the key
          const name = entity.name ?? entity.constructor?.name;
          return repoMap[name] ?? {};
        },
      }),
  } as any;

  return { created, mockValidator, mockDataSource, mockPackagesRepository };
}

describe('PackageImportService', () => {
  it('imports a skill package', async () => {
    const { created, mockValidator, mockDataSource, mockPackagesRepository } = makeMockRepos();
    const service = new PackageImportService(
      mockDataSource,
      mockValidator,
      mockPackagesRepository,
      new PackageImportMapper(),
      new NameResolverService(),
    );

    const result = await service.importPackage(makeValidSkillPackage());

    expect(result.createdIds.skills).toHaveLength(1);
    expect(result.warnings).toHaveLength(0);
    expect(created.skills[0].name).toBe('Imported Skill');
    expect(created.skillFiles[0].path).toBe('SKILL.md');
  });

  it('creates skill group if it does not exist', async () => {
    const { created, mockValidator, mockDataSource, mockPackagesRepository } = makeMockRepos();
    const service = new PackageImportService(
      mockDataSource,
      mockValidator,
      mockPackagesRepository,
      new PackageImportMapper(),
      new NameResolverService(),
    );

    await service.importPackage(makeValidSkillPackage());

    expect(created.skillGroups).toHaveLength(1);
    expect(created.skillGroups[0].name).toBe('Dev');
  });

  it('imports an agent package with dependencies', async () => {
    const { created, mockValidator, mockDataSource, mockPackagesRepository } = makeMockRepos();
    const service = new PackageImportService(
      mockDataSource,
      mockValidator,
      mockPackagesRepository,
      new PackageImportMapper(),
      new NameResolverService(),
    );

    const result = await service.importPackage(makeValidAgentPackage());

    expect(result.createdIds.agents).toHaveLength(1);
    expect(result.createdIds.skills).toHaveLength(1);
    expect(result.createdIds.commands).toHaveLength(1);
    expect(created.agents[0].name).toBe('Imported Agent');
    expect(created.commands[0].name).toBe('Run');
  });

  it('adds warning for unresolved model', async () => {
    const { mockValidator, mockDataSource, mockPackagesRepository } = makeMockRepos();
    mockValidator.validate = async () => ({
      valid: true,
      compatible: false,
      errors: [],
      warnings: ['Agent uses unknown model'],
    });
    const service = new PackageImportService(
      mockDataSource,
      mockValidator,
      mockPackagesRepository,
      new PackageImportMapper(),
      new NameResolverService(),
    );

    const result = await service.importPackage(makeValidAgentPackage());
    expect(result.warnings).toContain('Agent uses unknown model');
  });

  it('rejects invalid package', async () => {
    const { mockValidator, mockDataSource, mockPackagesRepository } = makeMockRepos();
    mockValidator.validate = async () => ({
      valid: false,
      compatible: false,
      errors: ['Broken ref'],
      warnings: [],
    });
    const service = new PackageImportService(
      mockDataSource,
      mockValidator,
      mockPackagesRepository,
      new PackageImportMapper(),
      new NameResolverService(),
    );

    expect(service.importPackage(makeValidSkillPackage())).rejects.toThrow('Broken ref');
  });

  it('renames on name conflict', async () => {
    const { created, mockValidator, mockDataSource, mockPackagesRepository } = makeMockRepos();
    // Pre-populate a skill with the same name
    created.skills.push({ id: 'existing', name: 'Imported Skill' });

    const service = new PackageImportService(
      mockDataSource,
      mockValidator,
      mockPackagesRepository,
      new PackageImportMapper(),
      new NameResolverService(),
    );
    await service.importPackage(makeValidSkillPackage());

    const newSkill = created.skills.find((s) => s.name === 'Imported Skill (imported)');
    expect(newSkill).toBeDefined();
  });
});
