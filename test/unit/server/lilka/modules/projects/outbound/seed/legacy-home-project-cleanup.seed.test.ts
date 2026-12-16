import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { LegacyHomeProjectCleanupSeed } from '@/server/lilka/projects/outbound/seed/legacy-home-project-cleanup.seed';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { FilesystemWatcherEntity } from '@/server/lilka/triggers/domain/filesystem-watcher/entities/filesystem-watcher.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { isHomeProjectPath, isHomeProjectPathResolved } from '@/server/shared/helpers/git-workspace.helper';
import { createLilkaSqliteDataSource } from '../../../../../../../shared/lilka-sqlite-test-db';

const makeLogger = () => ({
  debug: mock(() => undefined),
  info: mock(() => undefined),
  warn: mock(() => undefined),
  error: mock(() => undefined),
  setContext: mock(() => undefined),
});

describe('LegacyHomeProjectCleanupSeed with SQLite foreign keys enabled', () => {
  let db: DataSource;

  beforeEach(async () => {
    db = createLilkaSqliteDataSource();
    await db.initialize();
    await db.query('PRAGMA foreign_keys = ON');
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('normalizes home directory variants in isHomeProjectPath and isHomeProjectPathResolved', async () => {
    const home = homedir();
    expect(isHomeProjectPath(home)).toBe(true);
    expect(isHomeProjectPath(`${home}/`)).toBe(true);
    expect(isHomeProjectPath('~')).toBe(true);
    expect(isHomeProjectPath('~/')).toBe(true);
    expect(isHomeProjectPath(join(home, 'Documents'))).toBe(false);
    expect(isHomeProjectPath(null)).toBe(false);
    expect(await isHomeProjectPathResolved('~')).toBe(true);
    expect(await isHomeProjectPathResolved(tmpdir())).toBe(false);
  });

  it('removes legacy home projects on first boot even with non-cascading FK links, keeping conversations and real projects', async () => {
    const projectRepo = new ProjectRepositoryAdapter(makeLogger() as never, db.getRepository(ProjectEntity));
    const deleteProject = new DeleteProjectUseCase(makeLogger() as never, projectRepo, db);
    const syncCatalog = mock(async () => ({ version: 1 as const, projects: [] }));
    const seed = new LegacyHomeProjectCleanupSeed(makeLogger() as never, projectRepo, deleteProject, { sync: syncCatalog } as never);

    const homeProject = await db.getRepository(ProjectEntity).save({ name: 'Home Legacy', localFolderPath: homedir() });
    const tildeProject = await db.getRepository(ProjectEntity).save({ name: 'Tilde Legacy', localFolderPath: '~/' });
    const realProject = await db.getRepository(ProjectEntity).save({ name: 'Real Repo', localFolderPath: join(tmpdir(), 'real-repo') });

    // Project-owned agent referenced by a GLOBAL agency step (step_entity.agentId -> ON DELETE NO ACTION).
    const ownedAgent = await db.getRepository(AgentEntity).save({
      name: 'Legacy Home Agent',
      description: 'Owned by home project',
      systemPrompt: 'Test prompt',
      type: AgentType.INTERNAL,
      scopeProjectId: homeProject.id,
    });
    const globalAgency = await db.getRepository(AgencyEntity).save({
      name: 'Global System Agency',
      description: 'Global agency referencing owned agent',
      projectId: null,
    });
    const globalStep = await db.getRepository(StepEntity).save({
      agencyId: globalAgency.id,
      agentId: ownedAgent.id,
      name: 'Global step',
    });

    // Owned agencies with parentAgencyId self-reference (ON DELETE NO ACTION), nested steps (parentId ON DELETE NO ACTION),
    // and a filesystem watcher (agencyId ON DELETE NO ACTION).
    const parentAgency = await db.getRepository(AgencyEntity).save({
      name: 'Parent Agency',
      description: 'Parent owned agency',
      projectId: homeProject.id,
    });
    const childAgency = await db.getRepository(AgencyEntity).save({
      name: 'Child Agency',
      description: 'Child owned agency',
      projectId: homeProject.id,
      parentAgencyId: parentAgency.id,
    });
    const parentStep = await db.getRepository(StepEntity).save({
      agencyId: parentAgency.id,
      agentId: ownedAgent.id,
      name: 'Parent step',
    });
    await db.getRepository(StepEntity).save({
      agencyId: parentAgency.id,
      agentId: ownedAgent.id,
      parentId: parentStep.id,
      name: 'Child step',
    });
    await db.getRepository(FilesystemWatcherEntity).save({
      watchedPath: tmpdir(),
      agency: childAgency,
    });

    // Conversation bound to the legacy home project must survive with projectId = null.
    const conversation = await db.getRepository(ConversationEntity).save({
      title: 'Home chat history',
      kind: ConversationKind.AGENT,
      projectId: homeProject.id,
    });

    await seed.runBootstrap();

    const remainingProjects = await db.getRepository(ProjectEntity).find();
    expect(remainingProjects.map((project) => project.id)).toEqual([realProject.id]);
    expect(remainingProjects.some((project) => project.id === homeProject.id || project.id === tildeProject.id)).toBe(false);

    const survivingConversation = await db.getRepository(ConversationEntity).findOneBy({ id: conversation.id });
    expect(survivingConversation).not.toBeNull();
    expect(survivingConversation?.projectId).toBeNull();

    const refreshedGlobalStep = await db.getRepository(StepEntity).findOneBy({ id: globalStep.id });
    expect(refreshedGlobalStep).not.toBeNull();
    expect(refreshedGlobalStep?.agentId).toBeNull();

    expect(syncCatalog).toHaveBeenCalledTimes(1);
  });

  it('filters out any residual home project in QueryProjectsUseCase', async () => {
    const projectRepo = new ProjectRepositoryAdapter(makeLogger() as never, db.getRepository(ProjectEntity));
    const queryProjects = new QueryProjectsUseCase(makeLogger() as never, projectRepo);

    await db.getRepository(ProjectEntity).save({ name: 'Residual Home', localFolderPath: homedir() });
    const realProject = await db.getRepository(ProjectEntity).save({ name: 'App Repo', localFolderPath: join(tmpdir(), 'app-repo') });

    const listed = await queryProjects.execute();
    expect(listed.map((project) => project.id)).toEqual([realProject.id]);
  });
});
