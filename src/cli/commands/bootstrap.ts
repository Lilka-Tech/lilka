import { realpath } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { bootstrapCliProviderAndModel, type ResolvedCliProviderModel } from '../services/cli-provider-bootstrap.service';
import { CLI_EXIT_CODES, type CliBootstrapOptions, type CliCommandContext, CliConfigError } from '../types';

const MACHINE_OUTPUT_MODES = new Set(['json', 'ndjson']);

interface BootstrapProjectSummary {
  id: string;
  name: string;
  localFolderPath: string;
}

interface BootstrapPayload {
  schemaVersion: 1;
  status: 'completed';
  dataDir: string;
  databasePath: string;
  agentsHome: string;
  ephemeral: boolean;
  provider: { id: string; name: string; baseUrl: string } | null;
  model: { id: string; name: string } | null;
  project: BootstrapProjectSummary | null;
}

async function resolveCanonicalWorkspacePath(rawCwd: string): Promise<string> {
  try {
    return await realpath(resolve(rawCwd));
  } catch {
    throw new CliConfigError(`Workspace directory does not exist: ${rawCwd}`, 'INVALID_CWD');
  }
}

async function findProjectByCanonicalPath(projects: ProjectEntity[], canonicalCwd: string): Promise<BootstrapProjectSummary | null> {
  for (const project of projects) {
    const folderPath = project.localFolderPath;
    if (!folderPath) continue;
    const candidatePath = await realpath(folderPath).catch(() => resolve(folderPath));
    if (candidatePath === canonicalCwd) {
      return { id: project.id, name: project.name, localFolderPath: candidatePath };
    }
  }
  return null;
}

function allocateUniqueProjectName(existingProjects: ProjectEntity[], canonicalCwd: string): string {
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

async function createRegisteredBootstrapProject(context: CliCommandContext, projectName: string, canonicalCwd: string): Promise<BootstrapProjectSummary> {
  const createProject = context.runtime.app.get(CreateProjectUseCase, { strict: false });
  const [created, error] = await createProject.execute({ name: projectName, localFolderPath: canonicalCwd });
  if (error) throw error;
  if (!created) throw new Error(`Failed to register project for ${canonicalCwd}`);

  await context.runtime.app.get(WorkspaceToolsPermissionsSeed, { strict: false })?.seedPermissions();
  return { id: created.id, name: created.name, localFolderPath: created.localFolderPath ?? canonicalCwd };
}

async function resolveOrCreateBootstrapProject(context: CliCommandContext, rawCwd: string): Promise<BootstrapProjectSummary> {
  const canonicalCwd = await resolveCanonicalWorkspacePath(rawCwd);
  const projectRepo = context.runtime.app.get(ProjectRepository, { strict: false });
  const existingProjects = await projectRepo.findAll();

  const existing = await findProjectByCanonicalPath(existingProjects, canonicalCwd);
  if (existing) return existing;

  const projectName = allocateUniqueProjectName(existingProjects, canonicalCwd);
  return createRegisteredBootstrapProject(context, projectName, canonicalCwd);
}

function serializeBootstrapProvider(providerResult: ResolvedCliProviderModel | null): BootstrapPayload['provider'] {
  if (!providerResult) return null;
  return {
    id: providerResult.provider.id,
    name: providerResult.provider.name,
    baseUrl: providerResult.provider.baseUrl,
  };
}

function serializeBootstrapModel(providerResult: ResolvedCliProviderModel | null): BootstrapPayload['model'] {
  const model = providerResult?.model;
  if (!model) return null;
  return { id: model.id, name: model.name };
}

function buildBootstrapPayload(
  context: CliCommandContext,
  providerResult: ResolvedCliProviderModel | null,
  project: BootstrapProjectSummary | null,
): BootstrapPayload {
  return {
    schemaVersion: 1,
    status: 'completed',
    dataDir: context.runtime.dataDir,
    databasePath: context.runtime.databasePath,
    agentsHome: context.runtime.agentsHome,
    ephemeral: Boolean(context.runtime.ephemeralDir),
    provider: serializeBootstrapProvider(providerResult),
    model: serializeBootstrapModel(providerResult),
    project,
  };
}

function formatBootstrapTextOutput(payload: BootstrapPayload): string {
  const lines = ['Lilka runtime ready', `  dataDir: ${payload.dataDir}`, `  database: ${payload.databasePath}`, `  agentsHome: ${payload.agentsHome}`];
  if (payload.provider) {
    lines.push(`  provider: ${payload.provider.name} (${payload.provider.baseUrl})`);
  }
  if (payload.model) {
    lines.push(`  model: ${payload.model.name}`);
  }
  if (payload.project) {
    lines.push(`  project: ${payload.project.name} (${payload.project.localFolderPath})`);
  }
  return `${lines.join('\n')}\n`;
}

function writeBootstrapOutput(options: CliBootstrapOptions, context: CliCommandContext, payload: BootstrapPayload): void {
  if (MACHINE_OUTPUT_MODES.has(options.output)) {
    context.io.stdoutWrite(`${JSON.stringify(payload)}\n`);
    return;
  }
  if (!options.quiet) {
    context.io.stdoutWrite(formatBootstrapTextOutput(payload));
  }
}

export async function executeBootstrapCommand(options: CliBootstrapOptions, context: CliCommandContext): Promise<number> {
  const providerResult = await bootstrapCliProviderAndModel(context.runtime.app, options, {
    env: context.io.env,
    requireModel: false,
  });

  const project = options.cwd ? await resolveOrCreateBootstrapProject(context, options.cwd) : null;
  const payload = buildBootstrapPayload(context, providerResult, project);
  writeBootstrapOutput(options, context, payload);
  return CLI_EXIT_CODES.completed;
}
