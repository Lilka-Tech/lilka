export type ToolPermissionState = 'denied' | 'allowed' | 'ask';

export interface AgentToolPermissionRecord {
  toolId: string;
  needsApproval: boolean;
}

export interface AgentSkillRecord {
  id: string;
}

export interface NamedRecord {
  name: string;
}

export function getToolPermissionState(
  permissions: AgentToolPermissionRecord[],
  toolId: string,
): ToolPermissionState {
  const permission = permissions.find((item) => item.toolId === toolId);
  if (!permission) return 'denied';
  return permission.needsApproval ? 'ask' : 'allowed';
}

export function buildUpdatedToolPermissions(
  permissions: AgentToolPermissionRecord[],
  toolId: string,
  state: ToolPermissionState,
): AgentToolPermissionRecord[] {
  if (state === 'denied') {
    return permissions.filter((item) => item.toolId !== toolId);
  }

  return [
    ...permissions.filter((item) => item.toolId !== toolId),
    { toolId, needsApproval: state === 'ask' },
  ];
}

export function buildUpdatedSkillIds(
  skills: AgentSkillRecord[],
  skillId: string,
  enabled: boolean,
): string[] {
  const currentIds = skills.map((item) => item.id);
  return enabled ? [...currentIds, skillId] : currentIds.filter((id) => id !== skillId);
}

export function sortAndFilterByName<T extends NamedRecord>(
  items: T[] | undefined,
  query: string,
): T[] {
  if (!items?.length) return [];

  const sortedItems = [...items].sort((a, b) => a.name.localeCompare(b.name));
  if (!query.trim()) return sortedItems;

  const normalizedQuery = query.toLowerCase();
  return sortedItems.filter((item) => item.name.toLowerCase().includes(normalizedQuery));
}

export interface ToolGroupDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string | null;
  tools: { id: string; name: string }[];
}

export interface ToolWithPermission {
  id: string;
  name: string;
  permissionState: ToolPermissionState;
}

export interface ToolGroupWithPermissions {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string | null;
  tools: ToolWithPermission[];
}

export function buildToolGroupsWithPermissions(
  groups: ToolGroupDto[],
  permissions: AgentToolPermissionRecord[],
): ToolGroupWithPermissions[] {
  return groups.map((group) => ({
    ...group,
    tools: group.tools
      .map((tool) => ({
        ...tool,
        permissionState: getToolPermissionState(permissions, tool.id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

export function filterToolGroups(
  groups: ToolGroupWithPermissions[],
  query: string,
): ToolGroupWithPermissions[] {
  if (!query.trim()) return groups;
  const normalized = query.toLowerCase();
  return groups
    .map((group) => ({
      ...group,
      tools: group.tools.filter((tool) => tool.name.toLowerCase().includes(normalized)),
    }))
    .filter((group) => group.tools.length > 0);
}

export function buildGroupToolPermissions(
  currentPermissions: AgentToolPermissionRecord[],
  groupTools: { id: string }[],
  state: 'allowed' | 'denied',
): AgentToolPermissionRecord[] {
  const groupToolIds = new Set(groupTools.map((t) => t.id));
  const otherPermissions = currentPermissions.filter((p) => !groupToolIds.has(p.toolId));
  if (state === 'denied') return otherPermissions;
  return [
    ...otherPermissions,
    ...groupTools.map((tool) => ({ toolId: tool.id, needsApproval: false })),
  ];
}

// ── Skill Groups ──────────────────────────────────────────────

export interface SkillGroupDto {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  skills: { id: string; name: string; description: string }[];
}

export interface SkillWithState {
  id: string;
  name: string;
  isEnabled: boolean;
}

export interface SkillGroupWithState {
  id: string | null;
  name: string;
  skills: SkillWithState[];
}

export function buildSkillGroupsWithState(
  groups: SkillGroupDto[],
  allSkills: { id: string; name: string; groupId?: string | null }[],
  agentSkillIds: Set<string>,
): SkillGroupWithState[] {
  const groupedSkillIds = new Set<string>();

  const result: SkillGroupWithState[] = groups.map((group) => {
    const skills = group.skills
      .map((s) => {
        groupedSkillIds.add(s.id);
        return { id: s.id, name: s.name, isEnabled: agentSkillIds.has(s.id) };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { id: group.id, name: group.name, skills };
  });

  const ungrouped = allSkills
    .filter((s) => !groupedSkillIds.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, isEnabled: agentSkillIds.has(s.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (ungrouped.length > 0) {
    result.push({ id: null, name: 'Sem grupo', skills: ungrouped });
  }

  return result;
}

export function filterSkillGroups(
  groups: SkillGroupWithState[],
  query: string,
): SkillGroupWithState[] {
  if (!query.trim()) return groups;
  const normalized = query.toLowerCase();
  return groups
    .map((group) => ({
      ...group,
      skills: group.skills.filter((s) => s.name.toLowerCase().includes(normalized)),
    }))
    .filter((group) => group.skills.length > 0);
}

export function buildGroupSkillIds(
  currentSkillIds: string[],
  groupSkills: { id: string }[],
  action: 'activate' | 'deactivate',
): string[] {
  const groupIds = new Set(groupSkills.map((s) => s.id));
  if (action === 'deactivate') {
    return currentSkillIds.filter((id) => !groupIds.has(id));
  }
  const merged = new Set(currentSkillIds);
  for (const s of groupSkills) merged.add(s.id);
  return [...merged];
}
