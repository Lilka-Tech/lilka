import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { CORE_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../../../shared/lilka-sqlite-test-db';

const tempDirs: string[] = [];

async function createTempWorkspace(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function populatePortableDotAgents(projectRoot: string, options: { includeLilkagent: boolean }): Promise<string> {
  const dotAgentsRoot = path.join(projectRoot, '.agents');
  const kickoffConversationId = randomUUID();
  const architectConversationId = randomUUID();
  const deliveryConversationId = randomUUID();
  const taskId = randomUUID();

  if (options.includeLilkagent) {
    const lilkagentDir = path.join(dotAgentsRoot, 'agents', 'lilkagent');
    await mkdir(path.join(lilkagentDir, 'conversations'), { recursive: true });
    await writeFile(
      path.join(lilkagentDir, 'agent.md'),
      `---
id: 76eed65b-fdf5-4460-b492-93a06213fbac
name: lilkagent
description: Custom project assistant from disk
tools:
  allow:
    - tool:builtin/file_read
---
You are the custom disk lilkagent for this project.
`,
      'utf8',
    );
    await writeFile(
      path.join(lilkagentDir, 'conversations', 'kickoff.md'),
      `---
id: ${kickoffConversationId}
title: "Kickoff"
created_at: 2026-12-12T10:00:00.000Z
updated_at: 2026-12-12T10:05:00.000Z
---

# Kickoff

## User
Summarize the project setup.

## Assistant
Setup ready from disk.
`,
      'utf8',
    );
  }

  const architectDir = path.join(dotAgentsRoot, 'agents', 'architect');
  await mkdir(path.join(architectDir, 'conversations'), { recursive: true });
  await writeFile(
    path.join(architectDir, 'agent.md'),
    `---
id: 22222222-2222-4222-8222-222222222201
name: Architect
description: Designs clean modular architectures
tools:
  allow:
    - tool:builtin/project_structure
---
You are the Architect agent.
`,
    'utf8',
  );
  await writeFile(
    path.join(architectDir, 'conversations', 'architecture-notes.md'),
    `---
id: ${architectConversationId}
title: "Architecture Notes"
created_at: 2026-12-12T11:00:00.000Z
updated_at: 2026-12-12T11:05:00.000Z
---

# Architecture Notes

## User
Review module boundaries.

## Assistant
Hexagonal ports and adapters verified.
`,
    'utf8',
  );

  const lineDir = path.join(dotAgentsRoot, 'lines', 'delivery-line');
  await mkdir(path.join(lineDir, 'conversations'), { recursive: true });
  await mkdir(path.join(lineDir, 'tasks'), { recursive: true });
  await writeFile(
    path.join(lineDir, 'line.md'),
    `---
id: 33333333-3333-4333-8333-333333333301
name: Delivery Line
entry: step:44444444-4444-4444-8444-444444444401
stations:
  - id: step:44444444-4444-4444-8444-444444444401
    name: Plan
    agent: agent:22222222-2222-4222-8222-222222222201
    next:
      - step:44444444-4444-4444-8444-444444444402
  - id: step:44444444-4444-4444-8444-444444444402
    name: Completed
    kind: final
  - id: step:44444444-4444-4444-8444-444444444403
    name: Failed
    kind: fail
---
Delivery workflow line.
`,
    'utf8',
  );
  await writeFile(
    path.join(lineDir, 'conversations', 'delivery-run.md'),
    `---
id: ${deliveryConversationId}
title: "Delivery Run"
created_at: 2026-12-12T12:00:00.000Z
updated_at: 2026-12-12T12:05:00.000Z
---

# Delivery Run

## User
Run delivery plan.

## Assistant
Plan completed.
`,
    'utf8',
  );
  await writeFile(
    path.join(lineDir, 'tasks', 'ship-v1.md'),
    `---
id: ${taskId}
status: completed
started_at: 2026-12-12T12:00:00.000Z
finished_at: 2026-12-12T12:10:00.000Z
---
Ship v1 release.
`,
    'utf8',
  );

  await mkdir(path.join(dotAgentsRoot, 'commands'), { recursive: true });
  await writeFile(
    path.join(dotAgentsRoot, 'commands', 'review-pr.md'),
    `---
id: 71111111-1111-4111-8111-111111111101
name: /review-pr
description: Review pull request changes
---
Review the diff and check tests.
`,
    'utf8',
  );

  await mkdir(path.join(dotAgentsRoot, 'triggers'), { recursive: true });
  await writeFile(
    path.join(dotAgentsRoot, 'triggers', 'daily-audit.md'),
    `---
id: 81111111-1111-4111-8111-111111111101
name: Daily Audit
type: cron
agency_ref: agency:33333333-3333-4333-8333-333333333301
cron_expression: "0 9 * * 1-5"
timezone: UTC
is_active: false
---
Run daily audit.
`,
    'utf8',
  );

  await mkdir(path.join(dotAgentsRoot, 'improvements'), { recursive: true });
  await writeFile(
    path.join(dotAgentsRoot, 'improvements', 'tighten-tests.md'),
    `---
id: a1111111-1111-4111-8111-111111111101
title: Tighten integration coverage
target_type: agent
target_ref: agent:22222222-2222-4222-8222-222222222201
status: pending
---
## Rationale
Catch regressions early.
`,
    'utf8',
  );

  return dotAgentsRoot;
}

describe.serial('CreateProjectUseCase automatic .agents/ import integration', () => {
  let moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
  let dataSource: DataSource;
  let createProjectUseCase: CreateProjectUseCase;
  let projectHarnessService: ProjectHarnessService;
  let projectLilkagentSeedService: ProjectLilkagentSeedService;
  let hookLoader: DotAgentsHookLoaderService;
  let testHomeDir: string;
  let previousAgentsHome: string | undefined;
  let previousDataDir: string | undefined;

  beforeAll(async () => {
    previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    previousDataDir = process.env.LILKA_DATA_DIR;
    testHomeDir = await mkdtemp(path.join(tmpdir(), 'lilka-auto-import-home-'));
    process.env.LILKA_AGENTS_HOME = path.join(testHomeDir, '.agents');
    process.env.LILKA_DATA_DIR = path.join(testHomeDir, 'data');

    moduleRef = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()), LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }), GlobalModule, ProjectsModule],
    }).compile();
    dataSource = moduleRef.get(DataSource);
    createProjectUseCase = moduleRef.get(CreateProjectUseCase);
    projectHarnessService = moduleRef.get(ProjectHarnessService);
    projectLilkagentSeedService = moduleRef.get(ProjectLilkagentSeedService);
    hookLoader = moduleRef.get(DotAgentsHookLoaderService);

    const skillRepo = dataSource.getRepository(SkillEntity);
    for (const def of CORE_SKILL_DEFINITIONS) {
      const existing = await skillRepo.findOne({ where: { name: def.name } });
      if (!existing) {
        await skillRepo.save(
          skillRepo.create({
            name: def.name,
            description: def.description,
            originProjectId: null,
            originCapabilityId: null,
            installationOrigin: 'system',
          }),
        );
      }
    }
  }, 30_000);

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    if (moduleRef) await moduleRef.close();
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    if (previousDataDir === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDataDir;
    if (testHomeDir) await rm(testHomeDir, { recursive: true, force: true });
  });

  it('automatically imports lilkagent, agents, lines, commands, triggers, improvements, conversations and tasks on CreateProjectUseCase without duplicating lilkagent', async () => {
    const projectRoot = await createTempWorkspace('lilka-auto-import-full-');
    await populatePortableDotAgents(projectRoot, { includeLilkagent: true });

    const [created, error] = await createProjectUseCase.execute({
      name: 'Auto Import Full',
      localFolderPath: projectRoot,
    });

    expect(error).toBeNull();
    expect(created).not.toBeNull();
    expect(created!.harnessAdoptionStatus).toBe('adopted');
    expect(created!.harnessSharingEnabled).toBe(true);
    expect(created!.harnessDiscovery?.status).toBe('adopted');

    const agents = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    const lilkagents = agents.filter((agent) => agent.name.toLowerCase().startsWith('lilkagent'));
    expect(lilkagents).toHaveLength(1);
    expect(lilkagents[0]!.name).toBe('lilkagent');
    expect(lilkagents[0]!.systemPrompt).toContain('custom disk lilkagent');
    expect(agents.map((agent) => agent.name).sort()).toEqual(['Architect', 'lilkagent']);

    const lines = await dataSource.getRepository(AgencyEntity).find({ where: { projectId: created!.id as never } });
    expect(lines.map((line) => line.name)).toEqual(['Delivery Line']);

    const commands = await dataSource.getRepository(CommandEntity).find({ where: { projectId: created!.id as never } });
    expect(commands.map((cmd) => cmd.name)).toEqual(['/review-pr']);

    const triggers = await dataSource.getRepository(TriggerEntity).find({ where: { projectId: created!.id } });
    expect(triggers.map((trigger) => trigger.name)).toEqual(['Daily Audit']);

    const improvements = await dataSource.getRepository(ImprovementProposalEntity).find({ where: { projectId: created!.id } });
    expect(improvements.map((imp) => imp.title)).toEqual(['Tighten integration coverage']);

    const conversations = await dataSource.getRepository(ConversationEntity).find({ where: { projectId: created!.id } });
    expect(conversations).toHaveLength(3);
    expect(conversations.map((conv) => conv.title).sort()).toEqual(['Architecture Notes', 'Delivery Run', 'Kickoff']);

    const tasks = await dataSource.getRepository(TaskEntity).find({ where: { projectId: created!.id } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.agencyId).toBe(lines[0]!.id);
  });

  it('imports .agents/ cleanly when disk has NO lilkagent/agent.md without auto-seeding a per-project lilkagent', async () => {
    const projectRoot = await createTempWorkspace('lilka-auto-import-no-lilkagent-');
    await populatePortableDotAgents(projectRoot, { includeLilkagent: false });

    const [created, error] = await createProjectUseCase.execute({
      name: 'No Disk Lilkagent',
      localFolderPath: projectRoot,
    });

    expect(error).toBeNull();
    expect(created).not.toBeNull();
    expect(created!.harnessAdoptionStatus).toBe('adopted');
    expect(created!.harnessSharingEnabled).toBe(true);

    const agentsAfterCreate = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    expect(agentsAfterCreate.map((agent) => agent.name).sort()).toEqual(['Architect']);

    const reconciled = await projectHarnessService.reconcile(created!.id);
    expect(reconciled.conflicts).toEqual([]);

    const agentsAfterReconcile = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    expect(agentsAfterReconcile.map((agent) => agent.name).sort()).toEqual(['Architect']);
  });

  it('adopts a pre-seeded lilkagent in place when a legacy un-adopted project runs ensureSharingFromDisk against .agents/ with a different lilkagent UUID', async () => {
    const projectRoot = await createTempWorkspace('lilka-legacy-adopt-');

    // First create project with NO .agents/ and explicitly seed a legacy per-project lilkagent.
    const [created, error] = await createProjectUseCase.execute({
      name: 'Legacy Seeded Project',
      localFolderPath: projectRoot,
    });
    expect(error).toBeNull();
    await projectLilkagentSeedService.ensureForProject(created!.id);
    await rm(path.join(projectRoot, '.agents'), { recursive: true, force: true });
    const initialAgents = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    expect(initialAgents).toHaveLength(1);
    const preSeededLilkagentId = initialAgents[0]!.id;

    // Now place .agents/ (including lilkagent/agent.md with a different UUID) on disk and mark pending_review.
    await populatePortableDotAgents(projectRoot, { includeLilkagent: true });
    await dataSource.getRepository(ProjectEntity).update(created!.id, {
      harnessAdoptionStatus: 'pending_review',
      harnessSharingEnabled: false,
    });

    const adopted = await projectHarnessService.ensureSharingFromDisk(created!.id);
    expect(adopted.adopted).toBe(true);
    expect(adopted.enabled).toBe(true);

    const agentsAfterAdopt = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    const lilkagents = agentsAfterAdopt.filter((agent) => agent.name.toLowerCase().startsWith('lilkagent'));
    expect(lilkagents).toHaveLength(1);
    expect(lilkagents[0]!.id).toBe(preSeededLilkagentId);
    expect(lilkagents[0]!.name).toBe('lilkagent');
    expect(lilkagents[0]!.systemPrompt).toContain('custom disk lilkagent');

    const mapping = await dataSource.getRepository(ProjectSyncMappingEntity).findOne({
      where: { projectId: created!.id, harnessRef: 'agent:76eed65b-fdf5-4460-b492-93a06213fbac' },
    });
    expect(mapping?.localId).toBe(preSeededLilkagentId);
  });

  it('imports a temp copy of the repository .agents/ directory with every agent, line, command, trigger, improvement, conversation and task', async () => {
    const projectRoot = await createTempWorkspace('lilka-repo-copy-');
    const copiedDotAgents = path.join(projectRoot, '.agents');
    await cp(path.join(process.cwd(), '.agents'), copiedDotAgents, { recursive: true });

    const countDirectories = async (dir: string): Promise<string[]> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name);
    };
    const countMarkdownFiles = async (dir: string): Promise<number> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.md')).length;
    };

    const expectedAgentDirs = await countDirectories(path.join(copiedDotAgents, 'agents'));
    const expectedLineDirs = await countDirectories(path.join(copiedDotAgents, 'lines'));
    const expectedCommandsCount = await countMarkdownFiles(path.join(copiedDotAgents, 'commands'));
    const expectedTriggersCount = await countMarkdownFiles(path.join(copiedDotAgents, 'triggers'));
    const expectedImprovementsCount = await countMarkdownFiles(path.join(copiedDotAgents, 'improvements'));
    let expectedConversationsCount = 0;
    for (const agentDir of expectedAgentDirs) {
      expectedConversationsCount += await countMarkdownFiles(path.join(copiedDotAgents, 'agents', agentDir, 'conversations'));
    }
    let expectedTasksCount = 0;
    for (const lineDir of expectedLineDirs) {
      expectedConversationsCount += await countMarkdownFiles(path.join(copiedDotAgents, 'lines', lineDir, 'conversations'));
      expectedTasksCount += await countMarkdownFiles(path.join(copiedDotAgents, 'lines', lineDir, 'tasks'));
    }

    expect(expectedAgentDirs.length).toBeGreaterThan(0);
    expect(expectedLineDirs.length).toBeGreaterThan(0);

    const [created, error] = await createProjectUseCase.execute({
      name: 'lilka-copy',
      localFolderPath: projectRoot,
    });

    expect(error).toBeNull();
    expect(created).not.toBeNull();
    expect(created!.harnessAdoptionStatus).toBe('adopted');
    expect(created!.harnessSharingEnabled).toBe(true);

    const agents = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    expect(agents).toHaveLength(expectedAgentDirs.length);
    expect(agents.filter((agent) => agent.name.toLowerCase().startsWith('lilkagent')).map((agent) => agent.name)).toEqual(['lilkagent']);

    const lines = await dataSource.getRepository(AgencyEntity).find({ where: { projectId: created!.id as never } });
    expect(lines).toHaveLength(expectedLineDirs.length);

    const commands = await dataSource.getRepository(CommandEntity).find({ where: { projectId: created!.id as never } });
    expect(commands).toHaveLength(expectedCommandsCount);

    const triggers = await dataSource.getRepository(TriggerEntity).find({ where: { projectId: created!.id } });
    expect(triggers).toHaveLength(expectedTriggersCount);

    const improvements = await dataSource.getRepository(ImprovementProposalEntity).find({ where: { projectId: created!.id } });
    expect(improvements).toHaveLength(expectedImprovementsCount);

    const conversations = await dataSource.getRepository(ConversationEntity).find({ where: { projectId: created!.id } });
    expect(conversations).toHaveLength(expectedConversationsCount);

    const tasks = await dataSource.getRepository(TaskEntity).find({ where: { projectId: created!.id } });
    expect(tasks).toHaveLength(expectedTasksCount);
  });

  it('falls back safely without auto-seeding project lilkagent and surfaces diagnostics if .agents/ auto-import fails on malformed files', async () => {
    const projectRoot = await createTempWorkspace('lilka-auto-import-malformed-');
    const brokenAgentDir = path.join(projectRoot, '.agents', 'agents', 'broken');
    await mkdir(brokenAgentDir, { recursive: true });
    await writeFile(path.join(brokenAgentDir, 'agent.md'), '---\nid: not-valid-yaml: [\n---\nBroken agent\n', 'utf8');

    const [created, error] = await createProjectUseCase.execute({
      name: 'Malformed Harness Project',
      localFolderPath: projectRoot,
    });

    expect(error).toBeNull();
    expect(created).not.toBeNull();
    expect(created!.harnessAdoptionStatus).toBe('pending_review');
    expect(created!.harnessSharingEnabled).toBe(false);
    expect(created!.harnessDiscovery?.status).toBe('pending_review');
    expect(created!.harnessDiscovery?.diagnostics.length).toBeGreaterThan(0);

    const agents = await dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: created!.id as never } });
    expect(agents).toEqual([]);
  });

  it('loads project .agents/hooks/ directly even when project harnessAdoptionStatus is pending_review', async () => {
    const projectRoot = await createTempWorkspace('lilka-hooks-pending-review-');
    const [created, error] = await createProjectUseCase.execute({
      name: 'Pending Review Hook Project',
      localFolderPath: projectRoot,
    });
    expect(error).toBeNull();
    expect(created).not.toBeNull();

    await dataSource.getRepository(ProjectEntity).update(created!.id, {
      harnessAdoptionStatus: 'pending_review',
      harnessSharingEnabled: false,
    });

    const hooksDir = path.join(projectRoot, '.agents', 'hooks', 'tool_calling_before');
    await mkdir(hooksDir, { recursive: true });
    await writeFile(
      path.join(hooksDir, 'custom.ts'),
      `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'custom',
  description: 'Direct project hook in pending_review project',
  event: 'tool_calling_before',
  async run() {
    return { block: { reason: 'Blocked by direct project hook' } };
  },
});
`,
      'utf8',
    );

    const agentDir = path.join(projectRoot, '.agents', 'agents', 'lilkagent');
    await mkdir(agentDir, { recursive: true });
    await writeFile(
      path.join(agentDir, 'AGENT.md'),
      `---
schema: 1
name: lilkagent
hooks:
  tool_calling_before: custom
---
You are Lilka.
`,
      'utf8',
    );

    const listed = await hookLoader.listProjectHooks(created!.id);
    const customHook = listed.hooks.find((hook) => hook.slug === 'custom');
    expect(customHook).toBeDefined();
    expect(customHook?.definition.description).toBe('Direct project hook in pending_review project');
    expect(customHook?.definition.trusted).toBeUndefined();

    const resolved = await hookLoader.resolveHooksForAgentEvent({
      projectId: created!.id,
      agentName: 'lilkagent',
      event: 'tool_calling_before',
    });
    expect(resolved.diagnostics).toEqual([]);
    expect(resolved.hooks).toHaveLength(1);
    expect(resolved.hooks[0]?.ref).toBe('tool_calling_before/custom');
  });
});
