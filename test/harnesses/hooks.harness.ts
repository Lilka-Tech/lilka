import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DataSource, DataSourceOptions } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { EffectiveHookPlanResolver } from '@/server/lilka/hooks/application/planning';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsMemoryHooksService } from '@/server/lilka/hooks/application/services/dotagents-memory-hooks.service';
import { HookActionEntity, HookConfigurationRepository, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/domain/entities/hook-migration-diagnostic.entity';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { HookConfigurationRouter } from '@/server/lilka/hooks/inbound/routers/hook-configuration.router';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';
import { DotAgentsMemoryScopeService } from '@/server/lilka/memories/domain/services/dotagents-memory-scope.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import type { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { resolveSkillStorageRoot, skillStorageKey } from '@/server/lilka/skills/domain/services/skill-storage-root';
import type { ManifestScript } from '@/server/lilka/skills/domain/types/skill.types';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createLilkaDbHarness, type LilkaDbHarness } from './lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv, type TempWorkspace } from './temp-workspace';

export const HOOKS_CORE_ENTITIES = [
  HookDefinitionEntity,
  HookActionEntity,
  HookReactionDispatchEntity,
  HookMigrationDiagnosticEntity,
  ExecutionTraceEntity,
  TraceEventEntity,
  ProjectEntity,
  AgentEntity,
  SkillEntity,
  SkillFileEntity,
] as const;

export interface HooksHarnessOptions {
  /** Override entities (defaults to full Lilka SQLite schema so all hook action references resolve). */
  entities?: DataSourceOptions['entities'];
  /** Initialize the workspace as a Git repository. */
  git?: boolean;
  /** Store SQLite in a file inside the temp workspace instead of `:memory:`. */
  fileBacked?: boolean;
  /** Optional temp directory prefix. */
  prefix?: string;
}

export interface RegisterSkillScriptInput {
  skillId?: string;
  skillName: string;
  description?: string;
  originProjectId?: string | null;
  scriptName: string;
  scriptDescription?: string;
  entrypoint: string;
  content: string;
  arguments?: ManifestScript['arguments'];
  mode?: number;
}

export interface RegisteredSkillScriptFixture {
  skill: SkillEntity;
  scriptRef: string;
  skillDir: string;
  scriptPath: string;
}

export interface HooksHarness extends AsyncDisposable {
  readonly dataSource: DataSource;
  readonly workspace: TempWorkspace;
  readonly agentsHome: string;
  readonly hooksDir: string;
  readonly skillsDir: string;
  readonly repository: HookConfigurationRepository;
  readonly reactionRepository: TypeOrmReactionRepository;
  readonly planResolver: EffectiveHookPlanResolver;
  readonly runtime: HookRuntimeCoordinator;
  readonly skillScriptCatalog: RegisteredSkillScriptCatalog;
  readonly memoryHooks: DotAgentsMemoryHooksService;
  readonly memoryScope: DotAgentsMemoryScopeService;
  readonly tsHooks: DotAgentsHookLoaderService;
  readonly configurationService: HookConfigurationService;
  readonly configurationRouter: HookConfigurationRouter;
  writeHookFile(relativePath: string, content: string, options?: { projectWorkspace?: TempWorkspace }): string;
  registerSkillScript(input: RegisterSkillScriptInput): Promise<RegisteredSkillScriptFixture>;
  seedProject(overrides?: Partial<ProjectEntity>): Promise<ProjectEntity>;
  seedAgent(overrides?: Partial<AgentEntity>): Promise<AgentEntity>;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Reusable SQLite + `.agents/hooks` & `.agents/skills` workspace harness matching
 * `RegisteredSkillScriptCatalog` and `resolveSkillStorageRoot()` layout.
 */
export async function createHooksHarness(options: HooksHarnessOptions = {}): Promise<HooksHarness> {
  const workspace = createTempWorkspace(options.prefix ?? 'lilka-hooks-', {
    dotAgents: true,
    git: options.git,
  });
  const agentsHome = workspace.dotAgentsDir;
  const hooksDir = workspace.path('.agents', 'hooks');
  const skillsDir = workspace.path('.agents', 'skills');

  const restoreEnv = overrideProcessEnv({
    LILKA_AGENTS_HOME: agentsHome,
  });

  let dbHarness: LilkaDbHarness | null = null;
  try {
    dbHarness = await createLilkaDbHarness({
      fileBacked: options.fileBacked,
      entities: options.entities,
      prefix: options.prefix ? `${options.prefix}-db` : 'lilka-hooks-db',
    });
  } catch (error) {
    await dbHarness?.close().catch(() => undefined);
    restoreEnv();
    workspace.cleanup();
    throw error;
  }

  const dataSource = dbHarness.dataSource;

  const skillScriptsAdapter: Pick<SkillScriptService, 'getSkillScripts'> = {
    async getSkillScripts(skillId: string): Promise<ManifestScript[]> {
      const files = await dataSource.getRepository(SkillFileEntity).find({
        where: { skill: { id: skillId } },
      });
      const manifest = files.find((file) => file.path === 'manifest.json');
      if (!manifest) return [];
      return SkillScriptService.parseManifestScripts(manifest.content);
    },
  };

  const fileSyncAdapter: Pick<SkillFileSyncService, 'syncToFilesystem'> = {
    async syncToFilesystem(): Promise<void> {
      // Skill script files are materialized directly under `resolveSkillStorageRoot()`.
    },
  };

  const repository = new HookConfigurationRepository(dataSource);
  const reactionRepository = new TypeOrmReactionRepository(dataSource.getRepository(HookReactionDispatchEntity));
  const planResolver = new EffectiveHookPlanResolver();
  const runtime = new HookRuntimeCoordinator();
  const skillScriptCatalog = new RegisteredSkillScriptCatalog(dataSource, skillScriptsAdapter as SkillScriptService, fileSyncAdapter as SkillFileSyncService);
  const memoryHooks = new DotAgentsMemoryHooksService();
  const memoryScope = new DotAgentsMemoryScopeService();
  const tsHooks = new DotAgentsHookLoaderService(dataSource);
  const configurationService = new HookConfigurationService(dataSource, skillScriptsAdapter as SkillScriptService, fileSyncAdapter as SkillFileSyncService);
  const configurationRouter = new HookConfigurationRouter(configurationService, memoryHooks, memoryScope, dataSource.getRepository(ProjectEntity), tsHooks);

  const writeHookFile = (relativePath: string, content: string, writeOptions?: { projectWorkspace?: TempWorkspace }): string => {
    if (writeOptions?.projectWorkspace) {
      return writeOptions.projectWorkspace.writeFile(join('.agents', 'hooks', relativePath), content);
    }
    return workspace.writeFile(join('.agents', 'hooks', relativePath), content);
  };

  const registerSkillScript = async (input: RegisterSkillScriptInput): Promise<RegisteredSkillScriptFixture> => {
    const skillRepo = dataSource.getRepository(SkillEntity);
    const fileRepo = dataSource.getRepository(SkillFileEntity);

    const skillId = input.skillId ?? randomUUID();
    let skill = await skillRepo.findOneBy({ id: skillId });
    if (!skill) {
      skill = await skillRepo.save(
        skillRepo.create({
          id: skillId,
          name: input.skillName,
          description: input.description ?? `Hook test skill ${input.skillName}`,
          installationOrigin: 'local',
          groupId: null,
          originProjectId: input.originProjectId ?? null,
        }),
      );
    }

    const existingFiles = await fileRepo.find({ where: { skill: { id: skill.id } } });
    const existingManifest = existingFiles.find((file) => file.path === 'manifest.json');
    const currentScripts = existingManifest ? SkillScriptService.parseManifestScripts(existingManifest.content) : [];
    const nextScript: ManifestScript = {
      name: input.scriptName,
      description: input.scriptDescription ?? `Registered hook script ${input.scriptName}`,
      entrypoint: input.entrypoint,
      arguments: input.arguments ?? [],
    };
    const mergedScripts = [...currentScripts.filter((item) => item.name !== input.scriptName), nextScript];
    const manifestContent = JSON.stringify({ name: skill.name, description: skill.description, scripts: mergedScripts }, null, 2);

    if (existingManifest) {
      await fileRepo.update(existingManifest.id, { content: manifestContent });
    } else {
      await fileRepo.save(
        fileRepo.create({
          path: 'manifest.json',
          content: manifestContent,
          skill: { id: skill.id } as SkillEntity,
        }),
      );
    }

    const hasSkillMd = existingFiles.some((file) => file.path === 'SKILL.md');
    if (!hasSkillMd) {
      await fileRepo.save(
        fileRepo.create({
          path: 'SKILL.md',
          content: `# ${skill.name}\n\n${skill.description}\n`,
          skill: { id: skill.id } as SkillEntity,
        }),
      );
    }

    const storageRoot = resolveSkillStorageRoot();
    const skillDir = join(storageRoot, skillStorageKey(skill));
    const scriptPath = SkillScriptService.resolveSkillScriptPath(skillDir, input.entrypoint);
    mkdirSync(dirname(scriptPath), { recursive: true });
    writeFileSync(scriptPath, input.content, 'utf8');
    if (input.mode !== undefined) {
      chmodSync(scriptPath, input.mode);
    }

    return {
      skill,
      scriptRef: `${skill.id}:${input.scriptName}`,
      skillDir,
      scriptPath,
    };
  };

  const seedProject = async (overrides: Partial<ProjectEntity> = {}): Promise<ProjectEntity> => {
    const repo = dataSource.getRepository(ProjectEntity);
    return repo.save(
      repo.create({
        name: overrides.name ?? `Hooks Project ${randomUUID().slice(0, 8)}`,
        ownerId: overrides.ownerId ?? randomUUID(),
        localFolderPath: overrides.localFolderPath ?? workspace.mkdir(`projects/${randomUUID().slice(0, 8)}`),
        visibility: overrides.visibility ?? ProjectVisibility.PRIVATE,
        ...overrides,
      }),
    );
  };

  const seedAgent = async (overrides: Partial<AgentEntity> = {}): Promise<AgentEntity> => {
    const repo = dataSource.getRepository(AgentEntity);
    return repo.save(
      repo.create({
        id: (overrides.id ?? randomUUID()) as UUID,
        name: overrides.name ?? `Hooks Agent ${randomUUID().slice(0, 8)}`,
        description: overrides.description ?? 'Hooks test agent',
        ...overrides,
      }),
    );
  };

  const reset = async (): Promise<void> => {
    await dbHarness!.reset();
    for (const dir of [hooksDir, skillsDir]) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
    }
  };

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    try {
      await dbHarness?.close();
    } finally {
      restoreEnv();
      workspace.cleanup();
    }
  };

  return {
    dataSource,
    workspace,
    agentsHome,
    hooksDir,
    skillsDir,
    repository,
    reactionRepository,
    planResolver,
    runtime,
    skillScriptCatalog,
    memoryHooks,
    memoryScope,
    tsHooks,
    configurationService,
    configurationRouter,
    writeHookFile,
    registerSkillScript,
    seedProject,
    seedAgent,
    reset,
    close,
    [Symbol.asyncDispose]: close,
  };
}
