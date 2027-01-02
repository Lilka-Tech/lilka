import { realpath } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { QueryProjectByIdUseCase } from '@/server/lilka/projects/domain/use-cases/query-project-by-id.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import type { UUID } from '@/server/shared/types/uuid';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  asString,
  buildDaemonOptions,
  formatDateIso,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  orDash,
  orNull,
  parseScopedArgs,
  requirePositional,
  resolveProjectByIdentifier,
  type ScopedArgValues,
  writeJson,
} from './shared';

interface ProjectListItem {
  id: string;
  name: string;
  localFolderPath: string | null;
  description: string | null;
}

function serializeProjectListItem(project: { id: string; name: string; localFolderPath?: string | null; description?: string | null }): ProjectListItem {
  return {
    id: project.id,
    name: project.name,
    localFolderPath: orNull(project.localFolderPath),
    description: orNull(project.description),
  };
}

function writeProjectsListOutput(global: CliGlobalOptions, io: CliIo, items: ProjectListItem[]): void {
  if (isJsonOutput(global)) {
    writeJson(io, { projects: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No projects found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'PATH'],
      items.map((item) => [item.id, item.name, orDash(item.localFolderPath)]),
    )}\n`,
  );
}

async function handleProjectsList(global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => (await client.projectRouter.queryProjects.query()).map(serializeProjectListItem),
    local: async (runtime) => (await runtime.app.get(QueryProjectsUseCase, { strict: false }).execute()).map(serializeProjectListItem),
  });
  writeProjectsListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

async function resolveCanonicalDirectory(rawDir: string): Promise<string> {
  try {
    return await realpath(resolve(rawDir));
  } catch {
    throw new CliConfigError(`Directory does not exist: ${rawDir}`, 'INVALID_PATH');
  }
}

async function findExistingProjectAtDir(existingProjects: ProjectEntity[], canonicalDir: string): Promise<ProjectListItem | null> {
  for (const existing of existingProjects) {
    const folderPath = existing.localFolderPath;
    if (!folderPath) continue;
    const candidate = await realpath(folderPath).catch(() => resolve(folderPath));
    if (candidate === canonicalDir) {
      return { id: existing.id, name: existing.name, localFolderPath: candidate, description: orNull(existing.description) };
    }
  }
  return null;
}

function allocateProjectName(existingProjects: ProjectEntity[], canonicalDir: string, requestedName?: string): string {
  const existingNames = new Set(existingProjects.map((project) => project.name.toLowerCase()));
  const baseName = (requestedName ?? (basename(canonicalDir) || 'lilka-project')).slice(0, 88);
  let projectName = baseName;
  let suffix = 2;
  while (existingNames.has(projectName.toLowerCase())) {
    projectName = `${baseName.slice(0, 80)}-${suffix}`;
    suffix += 1;
  }
  return projectName;
}

async function createAndSeedProject(
  app: INestApplicationContext,
  projectName: string,
  canonicalDir: string,
  requestedDescription?: string,
): Promise<ProjectListItem> {
  const createProject = app.get(CreateProjectUseCase, { strict: false });
  const descField = requestedDescription ? { description: requestedDescription } : {};
  const [created, error] = await createProject.execute({ name: projectName, localFolderPath: canonicalDir, ...descField });
  if (error) throw error;
  if (!created) throw new Error(`Failed to register project for ${canonicalDir}`);

  const permsSeed = app.get(WorkspaceToolsPermissionsSeed, { strict: false });
  if (permsSeed) await permsSeed.seedPermissions();
  return { id: created.id, name: created.name, localFolderPath: created.localFolderPath ?? canonicalDir, description: orNull(created.description) };
}

async function initProjectLocally(
  app: INestApplicationContext,
  canonicalDir: string,
  requestedName?: string,
  requestedDescription?: string,
): Promise<{ created: boolean; project: ProjectListItem }> {
  const existingProjects = await app.get(ProjectRepository, { strict: false }).findAll();
  const matched = await findExistingProjectAtDir(existingProjects, canonicalDir);
  if (matched) return { created: false, project: matched };

  const projectName = allocateProjectName(existingProjects, canonicalDir, requestedName);
  const project = await createAndSeedProject(app, projectName, canonicalDir, requestedDescription);
  return { created: true, project };
}

async function handleProjectsInit(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const canonicalDir = await resolveCanonicalDirectory(positionals[1] ?? process.cwd());
  const requestedName = asString(values.name);
  const requestedDescription = asString(values.description);

  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => initProjectLocally(runtime.app, canonicalDir, requestedName, requestedDescription),
  });

  if (isJsonOutput(global)) {
    writeJson(io, result);
  } else {
    const verb = result.created ? 'Initialized' : 'Already registered';
    io.stdoutWrite(`${verb} project "${result.project.name}" (${result.project.id}) -> ${result.project.localFolderPath}\n`);
  }
  return CLI_EXIT_CODES.completed;
}

async function loadProjectDetail(app: INestApplicationContext, target: string) {
  const found = await resolveProjectByIdentifier(app, target);
  if (!found) throw new CliConfigError(`Project "${target}" not found.`, 'PROJECT_NOT_FOUND');

  const [withConversations, err] = await app.get(QueryProjectByIdUseCase, { strict: false }).execute(found.id);
  if (err) throw err;

  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const queryAgencies = app.get(QueryAgenciesUseCase, { strict: false });
  const [agents, lines] = await Promise.all([queryAgents.execute(found.id as UUID), queryAgencies.execute(found.id as UUID)]);
  return {
    id: found.id,
    name: found.name,
    localFolderPath: orNull(found.localFolderPath),
    description: orNull(found.description),
    conversationCount: withConversations ? withConversations.conversationIds.length : 0,
    agentCount: agents.length,
    lineCount: lines.length,
    createdAt: formatDateIso(found.createdAt),
    updatedAt: formatDateIso(found.updatedAt),
  };
}

async function handleProjectsInfo(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka projects info <id|name|path>');
  const detail = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => loadProjectDetail(runtime.app, target),
  });

  if (isJsonOutput(global)) {
    writeJson(io, { project: detail });
  } else {
    io.stdoutWrite(
      `${[
        `Project:       ${detail.name}`,
        `ID:            ${detail.id}`,
        `Path:          ${orDash(detail.localFolderPath)}`,
        `Description:   ${orDash(detail.description)}`,
        `Agents:        ${detail.agentCount}`,
        `Lines:         ${detail.lineCount}`,
        `Conversations: ${detail.conversationCount}`,
      ].join('\n')}\n`,
    );
  }
  return CLI_EXIT_CODES.completed;
}

async function removeProjectLocally(app: INestApplicationContext, target: string) {
  const found = await resolveProjectByIdentifier(app, target);
  if (!found) throw new CliConfigError(`Project "${target}" not found.`, 'PROJECT_NOT_FOUND');
  await app.get(DeleteProjectUseCase, { strict: false }).execute(found.id);
  return { removed: true, id: found.id, name: found.name };
}

async function handleProjectsRemove(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka projects remove <id|name>');
  const removed = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => removeProjectLocally(runtime.app, target),
  });

  if (isJsonOutput(global)) {
    writeJson(io, removed);
  } else {
    io.stdoutWrite(`Removed project "${removed.name}" (${removed.id}).\n`);
  }
  return CLI_EXIT_CODES.completed;
}

type ProjectActionHandler = (
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
) => Promise<number>;

const PROJECT_ACTION_HANDLERS: Readonly<Record<string, ProjectActionHandler>> = {
  list: (_v, _p, global, io, options) => handleProjectsList(global, io, options),
  init: handleProjectsInit,
  info: (_v, positionals, global, io, options) => handleProjectsInfo(positionals, global, io, options),
  remove: (_v, positionals, global, io, options) => handleProjectsRemove(positionals, global, io, options),
  delete: (_v, positionals, global, io, options) => handleProjectsRemove(positionals, global, io, options),
};

export async function handleProjects(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    name: { type: 'string' },
    description: { type: 'string' },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const handler = PROJECT_ACTION_HANDLERS[action];
  if (!handler) {
    throw new CliConfigError(`Unknown projects action "${action}". Expected one of: list, init, info, remove.`, 'UNKNOWN_SUBCOMMAND');
  }
  return handler(values, positionals, global, io, options);
}
