import type { Dirent } from 'node:fs';
import { cp, mkdir, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { UserSettingsContract } from '@/server/lilka/messages/domain/contracts/user-settings.contract';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { resolvePrivateMemoryPrincipal } from '@/server/shared/helpers/private-memory-principal.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { CliConfigError } from '../../types';

export interface MountedSkillDir {
  slug: string;
  targetDir: string;
}

async function readRelativeFileEntry(rootDir: string, fullPath: string): Promise<{ path: string; content: string } | null> {
  const content = await readFile(fullPath, 'utf8').catch(() => null);
  if (content === null) return null;
  return { path: relative(rootDir, fullPath).replaceAll('\\', '/'), content };
}

async function collectEntryRelativeFiles(rootDir: string, currentDir: string, entry: Dirent, files: Array<{ path: string; content: string }>): Promise<void> {
  const fullPath = join(currentDir, entry.name);
  if (entry.isDirectory()) {
    files.push(...(await collectRelativeFiles(rootDir, fullPath)));
    return;
  }
  if (!entry.isFile()) return;
  const item = await readRelativeFileEntry(rootDir, fullPath);
  if (item) files.push(item);
}

async function collectRelativeFiles(rootDir: string, currentDir = rootDir): Promise<Array<{ path: string; content: string }>> {
  const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
  const files: Array<{ path: string; content: string }> = [];
  for (const entry of entries) {
    await collectEntryRelativeFiles(rootDir, currentDir, entry, files);
  }
  return files;
}

function extractFrontmatterBlock(skillMarkdown: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMarkdown);
  return match ? match[1] : null;
}

function extractFrontmatterField(frontmatter: string | null, pattern: RegExp, fallback: string): string {
  if (!frontmatter) return fallback;
  const match = pattern.exec(frontmatter);
  const trimmed = match ? match[1].trim() : '';
  return trimmed || fallback;
}

function normalizeSkillName(name: string): string {
  return name.length < 3 ? `${name}-skill` : name;
}

function normalizeSkillDescription(name: string, description: string): string {
  return description.length < 5 ? `Mounted skill ${name}` : description;
}

function parseSkillMarkdownMetadata(folderName: string, skillMarkdown: string): { name: string; description: string } {
  const frontmatter = extractFrontmatterBlock(skillMarkdown);
  const name = normalizeSkillName(extractFrontmatterField(frontmatter, /^name\s*:\s*['"]?(.+?)['"]?\s*$/m, folderName));
  const description = normalizeSkillDescription(
    name,
    extractFrontmatterField(frontmatter, /^description\s*:\s*['"]?(.+?)['"]?\s*$/m, `Mounted skill from ${folderName}`),
  );
  return { name, description };
}

async function assertValidSkillsDirectory(skillsDir: string): Promise<void> {
  let sourceStat: Awaited<ReturnType<typeof stat>>;
  try {
    sourceStat = await stat(skillsDir);
  } catch {
    throw new CliConfigError(`--skills-dir path does not exist: ${skillsDir}`, 'INVALID_SKILLS_DIR');
  }
  if (!sourceStat.isDirectory()) {
    throw new CliConfigError(`--skills-dir must be a directory: ${skillsDir}`, 'INVALID_SKILLS_DIR');
  }
}

async function copySkillPackage(sourceDir: string, targetSkillsRoot: string, rawName: string, fallbackSlug: string): Promise<MountedSkillDir> {
  const slug = toDotAgentsSlug(rawName, 80, fallbackSlug);
  const targetDir = join(targetSkillsRoot, slug);
  await cp(sourceDir, targetDir, { recursive: true, force: true });
  return { slug, targetDir };
}

function isMountableSkillDirectory(entry: Dirent): boolean {
  return entry.isDirectory() && !entry.name.startsWith('.');
}

async function mountChildSkillDirectories(skillsDir: string, targetSkillsRoot: string): Promise<MountedSkillDir[]> {
  const entries = await readdir(skillsDir, { withFileTypes: true });
  const mounted: MountedSkillDir[] = [];
  for (const entry of entries) {
    if (!isMountableSkillDirectory(entry)) continue;
    mounted.push(await copySkillPackage(join(skillsDir, entry.name), targetSkillsRoot, entry.name, entry.name));
  }
  return mounted;
}

/**
 * Copies skill packages from `--skills-dir` into `{cwd}/.agents/skills/` without
 * mutating anything outside the workspace.
 */
export async function mountSkillsDirectoryIntoWorkspace(skillsDir: string, cwd: string): Promise<MountedSkillDir[]> {
  await assertValidSkillsDirectory(skillsDir);
  const targetSkillsRoot = join(cwd, DOTAGENTS_DIR, DOTAGENTS_LAYOUT.skillsDir);
  await mkdir(targetSkillsRoot, { recursive: true });

  const rootSkillMd = await stat(join(skillsDir, DOTAGENTS_LAYOUT.skillFile)).catch(() => null);
  if (rootSkillMd?.isFile()) {
    return [await copySkillPackage(skillsDir, targetSkillsRoot, basename(skillsDir), 'mounted-skill')];
  }
  return mountChildSkillDirectories(skillsDir, targetSkillsRoot);
}

async function createMountedSkill(
  app: INestApplicationContext,
  item: MountedSkillDir,
  projectId: string,
  skillMd: string,
  meta: { name: string; description: string },
): Promise<SkillEntity | null> {
  const createSkill = app.get(CreateSkillUseCase, { strict: false });
  const files = await collectRelativeFiles(item.targetDir);
  const [created] = await createSkill.execute({
    name: meta.name,
    description: meta.description,
    projectId,
    content: skillMd || undefined,
    files: files.length > 0 ? files : undefined,
    installationOrigin: 'local',
    originProjectId: projectId,
  });
  return created ?? null;
}

async function upsertDiskSkillFile(
  skillMutation: SkillMutationService,
  skillId: string,
  file: { path: string; content: string },
  existingByPath: Map<string, { id: string; content: string }>,
): Promise<void> {
  const current = existingByPath.get(file.path);
  if (!current) {
    await skillMutation.changeFile({ skillId, path: file.path, content: file.content });
    return;
  }
  if (current.content !== file.content) {
    await skillMutation.changeFile({ skillId, fileId: current.id, path: file.path, content: file.content });
  }
}

function isProtectedSkillFile(path: string): boolean {
  return path === 'manifest.json' || path === DOTAGENTS_LAYOUT.skillFile;
}

async function pruneStaleSkillFiles(
  skillMutation: SkillMutationService,
  skillId: string,
  existingFiles: Array<{ id: string; path: string }>,
  diskPaths: Set<string>,
): Promise<void> {
  const stale = existingFiles.filter((file) => !diskPaths.has(file.path) && !isProtectedSkillFile(file.path));
  for (const file of stale) {
    await skillMutation.changeFile({ skillId, fileId: file.id, remove: true });
  }
}

async function syncSkillFilesIfChanged(
  skillMutation: SkillMutationService,
  existing: SkillWithFiles,
  diskFiles: Array<{ path: string; content: string }>,
): Promise<void> {
  const existingFiles = existing.files ?? [];
  const existingByPath = new Map(existingFiles.map((file) => [file.path, file]));
  const diskPaths = new Set(diskFiles.map((file) => file.path));

  for (const file of diskFiles) {
    await upsertDiskSkillFile(skillMutation, existing.id, file, existingByPath);
  }
  await pruneStaleSkillFiles(skillMutation, existing.id, existingFiles, diskPaths);
}

async function updateSkillDescriptionIfChanged(app: INestApplicationContext, existing: SkillWithFiles, description: string): Promise<void> {
  if (existing.description === description) return;
  const updateSkill = app.get(UpdateSkillUseCase, { strict: false });
  if (updateSkill) {
    await updateSkill.execute({ id: existing.id, description });
  }
}

async function syncExistingMountedSkill(
  app: INestApplicationContext,
  existing: SkillWithFiles,
  item: MountedSkillDir,
  meta: { name: string; description: string },
): Promise<SkillEntity> {
  if (existing.originCapabilityId) return existing;
  await updateSkillDescriptionIfChanged(app, existing, meta.description);

  const skillMutation = app.get(SkillMutationService, { strict: false });
  if (!skillMutation) return existing;

  const diskFiles = await collectRelativeFiles(item.targetDir);
  if (diskFiles.length > 0) {
    await syncSkillFilesIfChanged(skillMutation, existing, diskFiles);
  }
  return existing;
}

async function findOrCreateMountedSkill(app: INestApplicationContext, item: MountedSkillDir, projectId: string): Promise<SkillEntity | null> {
  const skillMd = await readFile(join(item.targetDir, DOTAGENTS_LAYOUT.skillFile), 'utf8').catch(() => '');
  const meta = parseSkillMarkdownMetadata(item.slug, skillMd);
  const querySkillByName = app.get(QuerySkillByNameUseCase, { strict: false });
  const existing = (await querySkillByName.execute(meta.name, projectId)) as SkillWithFiles | null;
  if (existing) {
    return syncExistingMountedSkill(app, existing, item, meta);
  }
  return createMountedSkill(app, item, projectId, skillMd, meta);
}

async function ensureAgentSkillPermission(app: INestApplicationContext, agentId: UUID, skillId: UUID): Promise<void> {
  const dataSource = app.get(DataSource, { strict: false });
  if (!dataSource) return;
  const permissionRepo = dataSource.getRepository(ToolCallPermissionEntity);
  const existing = await permissionRepo.findOne({
    where: { agentId, kind: ToolCallPermissionKind.SKILL, skillId },
  });
  if (existing) return;
  const agent = await dataSource
    .getRepository(AgentEntity)
    .findOne({ where: { id: agentId }, select: { id: true, scopeProjectId: true } })
    .catch(() => null);
  if (agent && !agent.scopeProjectId) {
    // Global agents running inside a project workspace can use project-mounted CLI skills;
    // AgentCapabilityResolverService scopes them strictly to matching effectiveProjectId.
    await permissionRepo.save(permissionRepo.create({ agentId, kind: ToolCallPermissionKind.SKILL, skillId }));
    return;
  }
  const givePermission = app.get(GiveToolCallPermissionUseCase, { strict: false });
  await givePermission.execute({ agentId, kind: ToolCallPermissionKind.SKILL, skillId } as ToolCallPermissionEntity);
}

async function enableDirectSkillInjection(app: INestApplicationContext, agentId: UUID): Promise<void> {
  const updateAgent = app.get(UpdateAgentUseCase, { strict: false });
  if (!updateAgent) return;
  await updateAgent.execute(agentId, { injectSkillMarkdown: true }, { nativeIdentityMigration: true });
}

async function enableDirectSkillInjectionForAgents(app: INestApplicationContext, agentIds: Set<UUID>): Promise<void> {
  for (const agentId of agentIds) {
    await enableDirectSkillInjection(app, agentId);
  }
}

export async function attachMountedSkillsToAgent(app: INestApplicationContext, mounted: MountedSkillDir[], projectId: string, agentId: UUID): Promise<void> {
  if (mounted.length === 0) return;
  for (const item of mounted) {
    const skill = await findOrCreateMountedSkill(app, item, projectId);
    if (skill) {
      await ensureAgentSkillPermission(app, agentId, skill.id as UUID);
    }
  }
  await enableDirectSkillInjection(app, agentId);
}

async function grantSkillToAgentIds(app: INestApplicationContext, agentIds: Set<UUID>, skillId: UUID): Promise<void> {
  for (const agentId of agentIds) {
    await ensureAgentSkillPermission(app, agentId, skillId);
  }
}

async function syncAndGrantSkillToAgents(app: INestApplicationContext, item: MountedSkillDir, projectId: string, agentIds: Set<UUID>): Promise<void> {
  const skill = await findOrCreateMountedSkill(app, item, projectId);
  if (skill) await grantSkillToAgentIds(app, agentIds, skill.id as UUID);
}

export async function attachMountedSkillsToLineAgents(
  app: INestApplicationContext,
  agency: AgencyEntity,
  mounted: MountedSkillDir[],
  projectId: string,
): Promise<void> {
  if (mounted.length === 0) return;
  const stepAgentIds = new Set<UUID>();
  const queryAgencyById = app.get(QueryAgencyByIdUseCase, { strict: false });
  await collectAgencyAgentIds(agency, queryAgencyById, stepAgentIds, new Set<string>());
  if (stepAgentIds.size === 0) return;

  for (const item of mounted) {
    await syncAndGrantSkillToAgents(app, item, projectId, stepAgentIds);
  }
  await enableDirectSkillInjectionForAgents(app, stepAgentIds);
}

async function findProjectForCanonicalPath(existingProjects: ProjectEntity[], canonicalCwd: string): Promise<ProjectEntity | null> {
  for (const project of existingProjects) {
    const folderPath = project.localFolderPath;
    if (!folderPath) continue;
    const candidatePath = await realpath(folderPath).catch(() => resolve(folderPath));
    if (candidatePath === canonicalCwd) return project;
  }
  return null;
}

async function ensureGlobalLilkagent(app: INestApplicationContext, allAgents: AgentEntity[]): Promise<AgentEntity | undefined> {
  const existing = findGlobalLilkagent(allAgents);
  if (existing) return existing;

  const globalSeed = app.get(GlobalDefaultAgentSeed, { strict: false });
  if (globalSeed) await globalSeed.runBootstrap();
  const permsSeed = app.get(WorkspaceToolsPermissionsSeed, { strict: false });
  if (permsSeed) await permsSeed.seedPermissions();

  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  if (!queryAgents) return undefined;
  const refreshed = await queryAgents.execute();
  return findGlobalLilkagent(refreshed);
}

async function seedResolvedLilkagentPermissions(app: INestApplicationContext, projectId: string): Promise<void> {
  const permsSeed = app.get(WorkspaceToolsPermissionsSeed, { strict: false });
  if (!permsSeed) return;
  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const projectAgents = queryAgents ? await queryAgents.execute(projectId as UUID) : [];
  const projectLilkagent = findLilkagent(projectAgents);
  if (projectLilkagent) {
    await permsSeed.seedPermissions(projectLilkagent.id);
    return;
  }
  const allAgents = queryAgents ? await queryAgents.execute() : [];
  const globalLilkagent = await ensureGlobalLilkagent(app, allAgents);
  if (globalLilkagent) {
    await permsSeed.seedPermissions(globalLilkagent.id);
    return;
  }
  await permsSeed.seedPermissions();
}

function pickUniqueProjectName(existingProjects: ProjectEntity[], canonicalCwd: string): string {
  const existingNames = new Set(existingProjects.map((project) => project.name.toLowerCase()));
  const baseName = (basename(canonicalCwd) || 'cli-project').slice(0, 88);
  let projectName = baseName;
  let suffix = 2;
  while (existingNames.has(projectName.toLowerCase())) {
    projectName = `${baseName.slice(0, 80)}-${suffix}`;
    suffix += 1;
  }
  return projectName;
}

async function resolveCliLocalOwnerId(app: INestApplicationContext): Promise<string | null> {
  const userSettings = app.get(UserSettingsContract, { strict: false });
  if (!userSettings) return null;
  const settings = await userSettings.getOrCreateDefault().catch(() => null);
  return settings ? resolvePrivateMemoryPrincipal(settings) : null;
}

async function ensureProjectOwnerId(app: INestApplicationContext, projectRepo: ProjectRepository, project: ProjectEntity): Promise<ProjectEntity> {
  if (project.ownerId) return project;
  const ownerId = await resolveCliLocalOwnerId(app);
  if (!ownerId) return project;
  await projectRepo.update(project.id, { ownerId });
  return { ...project, ownerId };
}

async function createWorkspaceProject(app: INestApplicationContext, existingProjects: ProjectEntity[], canonicalCwd: string): Promise<ProjectEntity> {
  const createProject = app.get(CreateProjectUseCase, { strict: false });
  const projectName = pickUniqueProjectName(existingProjects, canonicalCwd);
  const ownerId = await resolveCliLocalOwnerId(app);
  const [created, error] = await createProject.execute({ name: projectName, localFolderPath: canonicalCwd }, ownerId);
  if (error) throw error;
  if (!created) throw new Error(`Failed to create project for workspace ${canonicalCwd}`);

  await seedResolvedLilkagentPermissions(app, created.id);
  return created;
}

export async function resolveOrCreateRunProject(app: INestApplicationContext, canonicalCwd: string): Promise<ProjectEntity> {
  const projectRepo = app.get(ProjectRepository, { strict: false });
  const existingProjects = await projectRepo.findAll();
  const matched = await findProjectForCanonicalPath(existingProjects, canonicalCwd);
  if (matched) {
    const owned = await ensureProjectOwnerId(app, projectRepo, matched);
    await seedResolvedLilkagentPermissions(app, owned.id);
    return owned;
  }
  return createWorkspaceProject(app, existingProjects, canonicalCwd);
}

function matchesEntityReference(entity: { id: string; name: string }, ref: string, lowered: string, slug: string): boolean {
  return entity.id === ref || entity.name.toLowerCase() === lowered || toDotAgentsSlug(entity.name) === slug;
}

function findEntityByRef<T extends { id: string; name: string }>(list: T[], ref: string): T | undefined {
  const lowered = ref.toLowerCase();
  const slug = toDotAgentsSlug(ref);
  return list.find((entity) => matchesEntityReference(entity, ref, lowered, slug));
}

function resolveExplicitTargetAgent(projectAgents: AgentEntity[], allAgents: AgentEntity[], requestedAgent: string): AgentEntity {
  const globalOnly = allAgents.filter((agent) => !agent.scopeProjectId);
  const found = findEntityByRef(projectAgents, requestedAgent) ?? findEntityByRef(globalOnly, requestedAgent) ?? findEntityByRef(allAgents, requestedAgent);
  if (!found) {
    throw new CliConfigError(`Agent "${requestedAgent}" not found.`, 'AGENT_NOT_FOUND');
  }
  return found;
}

function findLilkagent(agents: AgentEntity[]): AgentEntity | undefined {
  const target = LILKAGENT_NAME.toLowerCase();
  return agents.find((agent) => agent.name.toLowerCase() === target);
}

function findGlobalLilkagent(agents: AgentEntity[]): AgentEntity | undefined {
  const target = LILKAGENT_NAME.toLowerCase();
  return agents.find((agent) => !agent.scopeProjectId && agent.name.toLowerCase() === target);
}

function pickFallbackAgent(projectAgents: AgentEntity[], allAgents: AgentEntity[]): AgentEntity {
  const globalOnly = allAgents.filter((agent) => !agent.scopeProjectId);
  const candidates = [projectAgents[0], globalOnly[0], allAgents[0]];
  const fallback = candidates.find((agent): agent is AgentEntity => Boolean(agent));
  if (!fallback) {
    throw new CliConfigError('No target agent is available in the runtime.', 'AGENT_NOT_FOUND');
  }
  return fallback;
}

async function resolveDefaultProjectAgent(app: INestApplicationContext, projectAgents: AgentEntity[], allAgents: AgentEntity[]): Promise<AgentEntity> {
  const linkedProjectLilkagent = findLilkagent(projectAgents);
  if (linkedProjectLilkagent) return linkedProjectLilkagent;

  const globalLilkagent = await ensureGlobalLilkagent(app, allAgents);
  if (globalLilkagent) return globalLilkagent;
  return pickFallbackAgent(projectAgents, allAgents);
}

export async function resolveRunTargetAgent(app: INestApplicationContext, projectId: string, requestedAgent?: string): Promise<AgentEntity> {
  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const projectAgents = await queryAgents.execute(projectId as UUID);
  const allAgents = await queryAgents.execute();

  if (requestedAgent) {
    return resolveExplicitTargetAgent(projectAgents, allAgents, requestedAgent);
  }
  return resolveDefaultProjectAgent(app, projectAgents, allAgents);
}

export async function resolveRunTargetLine(app: INestApplicationContext, projectId: string, requestedLine: string): Promise<AgencyEntity> {
  const queryAgencies = app.get(QueryAgenciesUseCase, { strict: false });
  const queryAgencyById = app.get(QueryAgencyByIdUseCase, { strict: false });
  const projectAgencies = await queryAgencies.execute(projectId as UUID);
  const allAgencies = await queryAgencies.execute();

  const found = findEntityByRef(projectAgencies, requestedLine) ?? findEntityByRef(allAgencies, requestedLine);
  if (!found) {
    throw new CliConfigError(`Line "${requestedLine}" not found.`, 'LINE_NOT_FOUND');
  }
  const hydrated = await queryAgencyById.execute(found.id).catch(() => null);
  return hydrated ?? found;
}

function hasConfiguredAgentBackend(agent: AgentEntity): boolean {
  if (agent.executionSequence && agent.executionSequence.length > 0) return true;
  return [agent.model, agent.acpProvider, agent.acpCommand].some(Boolean);
}

async function bindModelToAgent(app: INestApplicationContext, agentId: UUID, model: ModelEntity): Promise<void> {
  const updateAgent = app.get(UpdateAgentUseCase, { strict: false });
  await updateAgent.execute(
    agentId,
    {
      modelId: model.id,
      executionSequence: [{ type: 'model', id: model.id }],
    },
    { nativeIdentityMigration: true },
  );
}

export async function ensureAgentHasModelConfigured(app: INestApplicationContext, agent: AgentEntity, model: ModelEntity): Promise<void> {
  if (hasConfiguredAgentBackend(agent)) return;
  await bindModelToAgent(app, agent.id, model);
}

function collectParallelChildAgentIds(children: NonNullable<NonNullable<AgencyEntity['steps']>[number]['parallelChildren']>, stepAgentIds: Set<UUID>): void {
  for (const child of children) {
    if (child.agentId) stepAgentIds.add(child.agentId as UUID);
  }
}

async function collectSubAgencyAgentIds(
  subAgencyId: string | null | undefined,
  queryAgencyById: QueryAgencyByIdUseCase,
  stepAgentIds: Set<UUID>,
  visitedAgencies: Set<string>,
): Promise<void> {
  if (!subAgencyId) return;
  const sub = await queryAgencyById.execute(subAgencyId as UUID).catch(() => null);
  if (sub) await collectAgencyAgentIds(sub, queryAgencyById, stepAgentIds, visitedAgencies);
}

async function collectStepAgentIds(
  step: NonNullable<AgencyEntity['steps']>[number],
  queryAgencyById: QueryAgencyByIdUseCase,
  stepAgentIds: Set<UUID>,
  visitedAgencies: Set<string>,
): Promise<void> {
  if (step.agentId) stepAgentIds.add(step.agentId as UUID);
  if (step.parallelChildren) collectParallelChildAgentIds(step.parallelChildren, stepAgentIds);
  await collectSubAgencyAgentIds(step.subAgencyId, queryAgencyById, stepAgentIds, visitedAgencies);
}

async function collectAgencyAgentIds(
  current: AgencyEntity,
  queryAgencyById: QueryAgencyByIdUseCase,
  stepAgentIds: Set<UUID>,
  visitedAgencies: Set<string>,
): Promise<void> {
  if (visitedAgencies.has(current.id)) return;
  visitedAgencies.add(current.id);
  for (const step of current.steps ?? []) {
    await collectStepAgentIds(step, queryAgencyById, stepAgentIds, visitedAgencies);
  }
}

function hasLineAgentModel(agent: AgentEntity): boolean {
  if (agent.executionSequence && agent.executionSequence.length > 0) return true;
  return Boolean(agent.model);
}

function shouldBindLineAgent(agent: AgentEntity | undefined, forceOverride: boolean): agent is AgentEntity {
  if (!agent) return false;
  if (forceOverride) return true;
  return !hasLineAgentModel(agent);
}

export async function bindModelToLineAgentsIfNeeded(
  app: INestApplicationContext,
  agency: AgencyEntity,
  model: ModelEntity,
  forceOverride: boolean,
): Promise<void> {
  const stepAgentIds = new Set<UUID>();
  const queryAgencyById = app.get(QueryAgencyByIdUseCase, { strict: false });
  await collectAgencyAgentIds(agency, queryAgencyById, stepAgentIds, new Set<string>());
  if (stepAgentIds.size === 0) return;

  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const byId = new Map((await queryAgents.execute()).map((agent) => [agent.id, agent]));

  for (const agentId of stepAgentIds) {
    if (shouldBindLineAgent(byId.get(agentId), forceOverride)) {
      await bindModelToAgent(app, agentId, model);
    }
  }
}
