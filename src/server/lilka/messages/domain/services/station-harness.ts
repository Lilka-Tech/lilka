import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { StationHarness } from '@/server/shared/types/agency.type';
import type { ResolvedAgentCapabilities } from './agent-capability-resolver.service';

/** Per-visit ceiling. Never write these settings back to a shared agent. */
export function resolveStationHarness(agent: AgentEntity, station: StationHarness = {}) {
  return {
    ...station,
    userMemory: agent.injectUserMemory !== false && station.userMemory !== false,
    projectMemory: agent.injectProjectMemory !== false && station.projectMemory !== false,
    knowledge: agent.injectKnowledgeContext !== false && station.knowledge !== false,
    skillMarkdown: agent.injectSkillMarkdown !== false && station.skillMarkdown !== false,
  };
}

const scopedMemoryTool =
  /^(?:memory_(?:list|read|search|write|delete|move|catalog|retrieve|maintain)|(?:read|write|list)_(?:operational|investigative)_memory(?:_tools)?)$/;

export function allowsStationTool(harness: StationHarness | undefined, name: string): boolean {
  if (harness?.toolNames && !harness.toolNames.includes(name)) return false;
  return !(harness?.userMemory === false && harness.projectMemory === false && scopedMemoryTool.test(name));
}

/** The same memory tool serves both scopes. Check the actual call, including nested code-mode calls. */
export function assertStationMemoryScope(harness: StationHarness | undefined, name: string, args: Record<string, unknown>): void {
  if (!harness || (harness.userMemory !== false && harness.projectMemory !== false) || !scopedMemoryTool.test(name)) return;
  if (args.scopeType === 'project' && harness.projectMemory !== false) return;
  if (args.scopeType === 'user' && harness.userMemory !== false) return;
  throw new Error(`Station does not permit this memory scope for ${name}`);
}

function includesName(names: string[] | undefined, name?: string): boolean {
  return names === undefined || (!!name && names.includes(name));
}

function toolName(tool: ToolCallPermissionEntity['tool']): string {
  if (!tool) return '';
  return tool.kind === 'custom' && tool.runtimeName ? tool.runtimeName : tool.name;
}

function permitsGrant(grant: ToolCallPermissionEntity, harness: StationHarness): boolean {
  if (grant.kind === ToolCallPermissionKind.SKILL || grant.skill) return includesName(harness.skillNames, grant.skill?.name);
  if (grant.kind === ToolCallPermissionKind.MCP || grant.mcp) return includesName(harness.mcpNames, grant.mcp?.name);
  if (grant.kind === ToolCallPermissionKind.ADVISOR) return !harness.toolNames;
  return allowsStationTool(harness, toolName(grant.tool));
}

export function stationPermissions(permissions: ToolCallPermissionEntity[], harness?: StationHarness): ToolCallPermissionEntity[] {
  return harness ? permissions.filter((grant) => permitsGrant(grant, harness)) : permissions;
}

export function stationCapabilities(resolved: ResolvedAgentCapabilities, harness?: StationHarness): ResolvedAgentCapabilities {
  if (!harness) return resolved;
  const skills = resolved.skills.filter((skill) => {
    if (!includesName(harness.skillNames, skill.name)) return false;
    return (!skill.discoveryOnly && harness.skillMarkdown !== false) || allowsStationTool(harness, 'read_skill');
  });
  return {
    toolPermissions: stationPermissions(resolved.toolPermissions, harness),
    skills: harness.skillMarkdown === false ? skills.map((skill) => ({ ...skill, files: [], discoveryOnly: true })) : skills,
  };
}
