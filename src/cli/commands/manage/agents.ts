import type { INestApplicationContext } from '@nestjs/common';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { diagnoseExecutor } from '@/server/lilka/messages/domain/services/executor-readiness';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  asRecord,
  asString,
  buildDaemonOptions,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  orDash,
  parseScopedArgs,
  requirePositional,
  resolveAgentByIdentifier,
  resolveModelByIdentifier,
  resolveOptionalProjectId,
  type ScopedArgValues,
  serializeAgentSummary,
  truncate,
  writeJson,
} from './shared';

function extractDaemonAgentModel(rawModel: unknown): { id: string; name: string } | null {
  const record = asRecord(rawModel);
  const id = record ? asString(record.id) : undefined;
  const name = record ? asString(record.name) : undefined;
  return id && name ? { id, name } : null;
}

function serializeDaemonAgent(agent: {
  id: string;
  name: string;
  type: string;
  scopeType?: string;
  scopeProjectId?: string | null;
  description?: string | null;
  systemPrompt?: string | null;
  model?: unknown;
  executionSequence?: unknown[];
}) {
  return serializeAgentSummary({
    id: agent.id,
    name: agent.name,
    type: agent.type,
    scopeType: agent.scopeType,
    scopeProjectId: agent.scopeProjectId,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    model: extractDaemonAgentModel(agent.model),
    executionSequence: agent.executionSequence,
  });
}

function writeAgentsListOutput(global: CliGlobalOptions, io: CliIo, items: Array<ReturnType<typeof serializeAgentSummary>>): void {
  if (isJsonOutput(global)) {
    writeJson(io, { agents: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No agents found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'TYPE', 'SCOPE', 'MODEL'],
      items.map((item) => [item.id, item.name, item.type, item.scopeType, item.model ? item.model.name : '-']),
    )}\n`,
  );
}

async function queryLocalAgents(app: INestApplicationContext, requestedProject?: string) {
  const projectId = (await resolveOptionalProjectId(app, requestedProject)) as UUID | undefined;
  const list = await app.get(QueryAgentsUseCase, { strict: false }).execute(projectId);
  return list.map(serializeAgentSummary);
}

async function handleAgentsList(values: ScopedArgValues, global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const requestedProject = asString(values.project);
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => {
      const list = requestedProject
        ? await client.agentRouter.queryAgentsByProject.query({ projectId: requestedProject })
        : await client.agentRouter.queryAgents.query();
      return list.map(serializeDaemonAgent);
    },
    local: (runtime) => queryLocalAgents(runtime.app, requestedProject),
  });
  writeAgentsListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

async function loadAgentDetail(app: INestApplicationContext, target: string) {
  const found = await resolveAgentByIdentifier(app, target);
  if (!found) throw new CliConfigError(`Agent "${target}" not found.`, 'AGENT_NOT_FOUND');

  const full = await app.get(QueryAgentByIdUseCase, { strict: false }).execute(found.id);
  const permissions = full.toolCallPermissions ?? [];
  return {
    ...serializeAgentSummary(full),
    toolUseMode: full.toolUseMode,
    skillUseMode: full.skillUseMode,
    mcpUseMode: full.mcpUseMode,
    executionSequence: full.executionSequence ?? [],
    permissionCounts: {
      total: permissions.length,
      skills: permissions.filter((perm) => perm.kind === ToolCallPermissionKind.SKILL).length,
      tools: permissions.filter((perm) => perm.kind === ToolCallPermissionKind.TOOL).length,
      mcps: permissions.filter((perm) => perm.kind === ToolCallPermissionKind.MCP).length,
    },
    readiness: diagnoseExecutor(full),
  };
}

function formatAgentDetailText(detail: Awaited<ReturnType<typeof loadAgentDetail>>): string {
  const scopeSuffix = detail.scopeProjectId ? ` (${detail.scopeProjectId})` : '';
  const modelName = detail.model ? detail.model.name : '-';
  const perms = detail.permissionCounts;
  return `${[
    `Agent:       ${detail.name}`,
    `ID:          ${detail.id}`,
    `Type:        ${detail.type}`,
    `Scope:       ${detail.scopeType}${scopeSuffix}`,
    `Model:       ${modelName}`,
    `Readiness:   ${detail.readiness.status}`,
    `Description: ${orDash(detail.description)}`,
    `Prompt:      ${orDash(truncate(detail.systemPrompt, 120))}`,
    `Permissions: ${perms.total} (skills=${perms.skills}, tools=${perms.tools}, mcps=${perms.mcps})`,
  ].join('\n')}\n`;
}

async function handleAgentsShow(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka agents show <id|name>');
  const detail = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => loadAgentDetail(runtime.app, target),
  });

  if (isJsonOutput(global)) writeJson(io, { agent: detail });
  else io.stdoutWrite(formatAgentDetailText(detail));
  return CLI_EXIT_CODES.completed;
}

async function resolveOptionalModelId(app: INestApplicationContext, requestedModel?: string): Promise<UUID | undefined> {
  if (!requestedModel) return undefined;
  const model = await resolveModelByIdentifier(app, requestedModel);
  if (!model) throw new CliConfigError(`Model "${requestedModel}" not found.`, 'MODEL_NOT_FOUND');
  return model.id as UUID;
}

function buildModelBindingPatch(modelId?: UUID) {
  return modelId ? { modelId, executionSequence: [{ type: 'model' as const, id: modelId }] } : {};
}

async function createAgentLocally(
  app: INestApplicationContext,
  params: { name: string; description: string; prompt: string | null; requestedProject?: string; requestedModel?: string },
) {
  const scopeProjectId = ((await resolveOptionalProjectId(app, params.requestedProject)) ?? null) as UUID | null;
  const modelId = await resolveOptionalModelId(app, params.requestedModel);
  const agent = await app.get(CreateAgentUseCase, { strict: false }).execute({
    name: params.name,
    description: params.description,
    systemPrompt: params.prompt,
    scopeProjectId,
    scopeType: scopeProjectId ? AgentScopeType.PROJECT : AgentScopeType.GLOBAL,
    ...buildModelBindingPatch(modelId),
  });
  return serializeAgentSummary(agent);
}

function resolveAgentCreateName(values: ScopedArgValues, positionals: string[]): string {
  const name = asString(values.name) ?? asString(positionals[1]);
  if (!name) {
    throw new CliConfigError('Usage: lilka agents create --name <name> [--description <desc>] [--prompt <text>] [--project <id>]', 'MISSING_ARGUMENT');
  }
  return name;
}

async function handleAgentsCreate(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const name = resolveAgentCreateName(values, positionals);
  const description = asString(values.description) ?? '';
  const prompt = asString(values.prompt) ?? asString(values['system-prompt']) ?? null;
  const requestedProject = asString(values.project);
  const requestedModel = asString(values.model);

  const created = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => createAgentLocally(runtime.app, { name, description, prompt, requestedProject, requestedModel }),
  });

  if (isJsonOutput(global)) writeJson(io, { created: true, agent: created });
  else io.stdoutWrite(`Created agent "${created.name}" (${created.id}).\n`);
  return CLI_EXIT_CODES.completed;
}

function readOptionalRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function extractAgentUpdateFields(values: ScopedArgValues) {
  const newName = asString(values.name);
  const newDescription = readOptionalRawString(values.description);
  const newPrompt = readOptionalRawString(values.prompt) ?? readOptionalRawString(values['system-prompt']);
  const requestedModel = asString(values.model);
  const hasAny = [newName, newDescription, newPrompt, requestedModel].some((v) => v !== undefined);
  if (!hasAny) {
    throw new CliConfigError('Provide at least one field to update (--name, --description, --prompt, --model).', 'MISSING_UPDATE_FIELDS');
  }
  return { newName, newDescription, newPrompt, requestedModel };
}

function buildAgentUpdatePayload(fields: { newName?: string; newDescription?: string; newPrompt?: string }, modelId?: UUID) {
  const payload: Record<string, unknown> = { ...buildModelBindingPatch(modelId) };
  if (fields.newName !== undefined) payload.name = fields.newName;
  if (fields.newDescription !== undefined) payload.description = fields.newDescription;
  if (fields.newPrompt !== undefined) payload.systemPrompt = fields.newPrompt;
  return payload;
}

async function updateAgentLocally(
  app: INestApplicationContext,
  target: string,
  fields: { newName?: string; newDescription?: string; newPrompt?: string; requestedModel?: string },
) {
  const found = await resolveAgentByIdentifier(app, target);
  if (!found) throw new CliConfigError(`Agent "${target}" not found.`, 'AGENT_NOT_FOUND');

  const modelId = await resolveOptionalModelId(app, fields.requestedModel);
  const agent = await app.get(UpdateAgentUseCase, { strict: false }).execute(found.id, buildAgentUpdatePayload(fields, modelId));
  return serializeAgentSummary(agent);
}

async function handleAgentsUpdate(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka agents update <id|name> [--name <n>] [--description <d>] [--prompt <p>] [--model <m>]');
  const fields = extractAgentUpdateFields(values);

  const updated = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => updateAgentLocally(runtime.app, target, fields),
  });

  if (isJsonOutput(global)) writeJson(io, { updated: true, agent: updated });
  else io.stdoutWrite(`Updated agent "${updated.name}" (${updated.id}).\n`);
  return CLI_EXIT_CODES.completed;
}

async function deleteAgentLocally(app: INestApplicationContext, target: string) {
  const found = await resolveAgentByIdentifier(app, target);
  if (!found) throw new CliConfigError(`Agent "${target}" not found.`, 'AGENT_NOT_FOUND');
  const result = await app.get(DeleteAgentUseCase, { strict: false }).execute(found.id);
  return { deleted: true, id: result.id, name: result.name };
}

async function handleAgentsDelete(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka agents delete <id|name>');
  const deleted = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => deleteAgentLocally(runtime.app, target),
  });

  if (isJsonOutput(global)) writeJson(io, deleted);
  else io.stdoutWrite(`Deleted agent "${deleted.name}" (${deleted.id}).\n`);
  return CLI_EXIT_CODES.completed;
}

type AgentActionHandler = (
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
) => Promise<number>;

const AGENT_ACTION_HANDLERS: Readonly<Record<string, AgentActionHandler>> = {
  list: (values, _p, global, io, options) => handleAgentsList(values, global, io, options),
  show: (_v, positionals, global, io, options) => handleAgentsShow(positionals, global, io, options),
  create: handleAgentsCreate,
  update: handleAgentsUpdate,
  delete: (_v, positionals, global, io, options) => handleAgentsDelete(positionals, global, io, options),
  remove: (_v, positionals, global, io, options) => handleAgentsDelete(positionals, global, io, options),
};

export async function handleAgents(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    name: { type: 'string' },
    description: { type: 'string' },
    prompt: { type: 'string' },
    'system-prompt': { type: 'string' },
    project: { type: 'string' },
    model: { type: 'string' },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const handler = AGENT_ACTION_HANDLERS[action];
  if (!handler) {
    throw new CliConfigError(`Unknown agents action "${action}". Expected one of: list, show, create, update, delete.`, 'UNKNOWN_SUBCOMMAND');
  }
  return handler(values, positionals, global, io, options);
}
