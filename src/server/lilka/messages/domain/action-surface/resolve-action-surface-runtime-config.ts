import type { McpExpansionBinding } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import type { ActionSurfaceExtensionBinding } from '@/server/lilka/plugins/domain/action-surface/action-surface-extension.types';
import { extensionProviderId } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import type { ActionSurfaceConfig } from '@/server/shared/types/action-surface';
import { ActionSurfacePersistedConfigSchema } from '@/server/shared/types/action-surface';
import type { AttachedSkillMetadata, DomainToolSet } from '@/server/shared/types/message-generation.type';
import { mcpExpansionProviderId } from './mcp-expansion-materialize';

/** Rough token budget per choice candidate when sizing the surface from the model window. */
export const ACTION_SURFACE_TOKENS_PER_CANDIDATE = 150;
const MIN_SURFACE_ACTIONS = 4;
const MAX_SURFACE_ACTIONS = 255;

export type ActionSurfaceRuntimeConfig = ActionSurfaceConfig & {
  maxActions: number;
  enabledProviders: string[];
};

export function maxActionsForContextWindow(contextWindow?: number | null): number {
  const window = contextWindow && contextWindow > 0 ? contextWindow : 128_000;
  return Math.min(MAX_SURFACE_ACTIONS, Math.max(MIN_SURFACE_ACTIONS, Math.floor(window / ACTION_SURFACE_TOKENS_PER_CANDIDATE)));
}

const internalToolNames = new Set(['execute_tool', 'execute_mcp', 'search_tools', 'find_mcp', 'search_skills']);
const filesystemToolPattern = /^(file_|dir_|shell_cat$|cat$|shell_ls$|find_project_folders$)/;

function hasCapabilityTools(tools: DomainToolSet): boolean {
  return Object.keys(tools).some(
    (name) =>
      !internalToolNames.has(name) &&
      !filesystemToolPattern.test(name) &&
      !/(^|_)skill/.test(name) &&
      tools[name].actionProviderId !== 'mcp' &&
      !/^mcp[_:]/.test(name),
  );
}

function hasMcpTools(tools: DomainToolSet): boolean {
  return Object.entries(tools).some(([name, tool]) => tool.actionProviderId === 'mcp' || /^mcp[_:]/.test(name));
}

export function resolveEnabledActionSurfaceProviders(input: {
  tools: DomainToolSet;
  workspaceRoot?: string;
  attachedSkills?: AttachedSkillMetadata[];
  extensionBindings?: ActionSurfaceExtensionBinding[];
  mcpExpansionBindings?: McpExpansionBinding[];
  includeOrchestration?: boolean;
}): string[] {
  const enabled = new Set<string>();
  if (input.workspaceRoot && Object.keys(input.tools).some((name) => filesystemToolPattern.test(name))) enabled.add('filesystem');
  if (input.tools.search_tools || hasCapabilityTools(input.tools)) enabled.add('tools');
  if (input.tools.find_mcp || hasMcpTools(input.tools)) enabled.add('mcp');
  if ((input.attachedSkills?.length ?? 0) > 0 || input.tools.search_skills || input.tools.read_skill) enabled.add('skills');
  if (input.includeOrchestration) enabled.add('orchestration');
  for (const binding of input.extensionBindings ?? []) enabled.add(extensionProviderId(binding.manifest.id));
  if (enabled.has('mcp')) {
    for (const binding of input.mcpExpansionBindings ?? []) enabled.add(mcpExpansionProviderId(binding.mcpId, binding.expansion.expansionId));
  }
  return [...enabled];
}

export function resolveActionSurfaceRuntimeConfig(input: {
  persisted?: Partial<ActionSurfaceConfig> | null;
  contextWindow?: number | null;
  tools: DomainToolSet;
  workspaceRoot?: string;
  attachedSkills?: AttachedSkillMetadata[];
  extensionBindings?: ActionSurfaceExtensionBinding[];
  mcpExpansionBindings?: McpExpansionBinding[];
  includeOrchestration?: boolean;
}): ActionSurfaceRuntimeConfig {
  const persisted = ActionSurfacePersistedConfigSchema.parse(input.persisted ?? {});
  return {
    ...persisted,
    maxActions: maxActionsForContextWindow(input.contextWindow),
    enabledProviders: resolveEnabledActionSurfaceProviders(input),
  };
}
