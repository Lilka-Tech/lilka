import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { QuerySkillFilesUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-files.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  asString,
  buildDaemonOptions,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  matchesNamedIdentifier,
  orEmpty,
  orNull,
  parseScopedArgs,
  requirePositional,
  resolveAgentByIdentifier,
  resolveOptionalProjectId,
  type ScopedArgValues,
  truncate,
  writeJson,
} from './shared';

interface SerializedSkillItem {
  id: string;
  name: string;
  description: string;
  installationOrigin: string;
  originProjectId: string | null;
  readOnly: boolean;
}

function serializeSkillItem(skill: {
  id: string;
  name: string;
  description?: string | null;
  installationOrigin: string;
  originProjectId?: string | null;
  originCapabilityId?: string | null;
}): SerializedSkillItem {
  return {
    id: skill.id,
    name: skill.name,
    description: orEmpty(skill.description),
    installationOrigin: skill.installationOrigin,
    originProjectId: orNull(skill.originProjectId),
    readOnly: !skill.originProjectId || Boolean(skill.originCapabilityId),
  };
}

function buildDaemonSkillsQuery(requestedProject: string | undefined, includeInvalid: boolean) {
  return {
    ...(requestedProject ? { projectId: requestedProject } : {}),
    ...(includeInvalid ? { includeInvalid: true } : {}),
    metadataOnly: true,
  };
}

async function queryLocalSkills(app: INestApplicationContext, requestedProject: string | undefined, includeInvalid: boolean): Promise<SerializedSkillItem[]> {
  const projectId = await resolveOptionalProjectId(app, requestedProject);
  const [list, err] = await app.get(QuerySkillsUseCase, { strict: false }).execute({ projectId, includeInvalid });
  if (err) throw err;
  return (list ?? []).map(serializeSkillItem);
}

function writeSkillsListOutput(global: CliGlobalOptions, io: CliIo, items: SerializedSkillItem[]): void {
  if (isJsonOutput(global)) {
    writeJson(io, { skills: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No skills found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'ORIGIN', 'SCOPE', 'DESCRIPTION'],
      items.map((item) => [item.id, item.name, item.installationOrigin, item.originProjectId ? 'project' : 'global', truncate(item.description, 48)]),
    )}\n`,
  );
}

async function handleSkillsList(values: ScopedArgValues, global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const requestedProject = asString(values.project);
  const includeInvalid = values['include-invalid'] === true;

  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => (await client.skillRouter.querySkills.query(buildDaemonSkillsQuery(requestedProject, includeInvalid))).map(serializeSkillItem),
    local: (runtime) => queryLocalSkills(runtime.app, requestedProject, includeInvalid),
  });
  writeSkillsListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

async function findSkillByTarget(app: INestApplicationContext, target: string): Promise<SkillEntity> {
  const [all, err] = await app.get(QuerySkillsUseCase, { strict: false }).execute({ includeInvalid: true });
  if (err) throw err;
  const lowered = target.toLowerCase();
  const slug = toDotAgentsSlug(target);
  const skill = (all ?? []).find((item) => matchesNamedIdentifier(item, target, lowered, slug));
  if (!skill) throw new CliConfigError(`Skill "${target}" not found.`, 'SKILL_NOT_FOUND');
  return skill;
}

function pickSkillFile<T extends { path: string }>(files: T[], requestedFile: string): T | null {
  const byRequested = files.find((file) => file.path.toLowerCase() === requestedFile.toLowerCase());
  if (byRequested) return byRequested;
  return files.find((file) => file.path.toLowerCase() === 'skill.md') ?? files[0] ?? null;
}

async function readSkillDetailLocally(app: INestApplicationContext, target: string, requestedFile: string) {
  const skill = await findSkillByTarget(app, target);
  const files = await app.get(QuerySkillFilesUseCase, { strict: false }).execute(skill.id);
  const targetFile = pickSkillFile(files, requestedFile);
  return {
    id: skill.id,
    name: skill.name,
    description: orEmpty(skill.description),
    file: targetFile ? targetFile.path : null,
    content: targetFile ? targetFile.content : '',
    files: files.map((file) => file.path),
  };
}

function writeSkillReadOutput(global: CliGlobalOptions, io: CliIo, detail: Awaited<ReturnType<typeof readSkillDetailLocally>>, requestedFile: string): void {
  if (isJsonOutput(global)) {
    writeJson(io, { skill: detail });
    return;
  }
  if (detail.content) {
    io.stdoutWrite(detail.content.endsWith('\n') ? detail.content : `${detail.content}\n`);
    return;
  }
  io.stdoutWrite(`Skill "${detail.name}" (${detail.id}) has no content in ${detail.file ?? requestedFile}.\n`);
}

async function handleSkillsRead(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka skills read <name|id> [--file <relativePath>]');
  const requestedFile = asString(values.file) ?? 'SKILL.md';

  const detail = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => readSkillDetailLocally(runtime.app, target, requestedFile),
  });
  writeSkillReadOutput(global, io, detail, requestedFile);
  return CLI_EXIT_CODES.completed;
}

async function attachSkillLocally(app: INestApplicationContext, skillTarget: string, agentTarget: string) {
  const skill = await findSkillByTarget(app, skillTarget);
  const agent = await resolveAgentByIdentifier(app, agentTarget);
  if (!agent) throw new CliConfigError(`Agent "${agentTarget}" not found.`, 'AGENT_NOT_FOUND');

  const permissionRepo = app.get(DataSource, { strict: false }).getRepository(ToolCallPermissionEntity);
  const existing = await permissionRepo.findOne({
    where: { agentId: agent.id, kind: ToolCallPermissionKind.SKILL, skillId: skill.id as UUID },
  });
  if (!existing) {
    await app.get(GiveToolCallPermissionUseCase, { strict: false }).execute({
      agentId: agent.id,
      kind: ToolCallPermissionKind.SKILL,
      skillId: skill.id as UUID,
    } as ToolCallPermissionEntity);
  }
  return {
    attached: true,
    alreadyAttached: Boolean(existing),
    skill: { id: skill.id, name: skill.name },
    agent: { id: agent.id, name: agent.name },
  };
}

async function handleSkillsAttach(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const skillTarget = positionals[1];
  const agentTarget = asString(values.agent);
  if (!skillTarget || !agentTarget) {
    throw new CliConfigError('Usage: lilka skills attach <skillId|name> --agent <agentId|name>', 'MISSING_ARGUMENT');
  }

  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => attachSkillLocally(runtime.app, skillTarget, agentTarget),
  });

  if (isJsonOutput(global)) {
    writeJson(io, result);
  } else {
    const note = result.alreadyAttached ? ' (already attached)' : '';
    io.stdoutWrite(`Attached skill "${result.skill.name}" to agent "${result.agent.name}"${note}.\n`);
  }
  return CLI_EXIT_CODES.completed;
}

type SkillActionHandler = (
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
) => Promise<number>;

const SKILL_ACTION_HANDLERS: Readonly<Record<string, SkillActionHandler>> = {
  list: (values, _p, global, io, options) => handleSkillsList(values, global, io, options),
  read: handleSkillsRead,
  attach: handleSkillsAttach,
};

export async function handleSkills(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    project: { type: 'string' },
    agent: { type: 'string' },
    file: { type: 'string' },
    'include-invalid': { type: 'boolean', default: false },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const handler = SKILL_ACTION_HANDLERS[action];
  if (!handler) {
    throw new CliConfigError(`Unknown skills action "${action}". Expected one of: list, read, attach.`, 'UNKNOWN_SUBCOMMAND');
  }
  return handler(values, positionals, global, io, options);
}
