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

export function sortAndFilterByName<T extends NamedRecord>(items: T[] | undefined, query: string): T[] {
  if (!items?.length) return [];

  const sortedItems = [...items].sort((a, b) => a.name.localeCompare(b.name));
  if (!query.trim()) return sortedItems;

  const normalizedQuery = query.toLowerCase();
  return sortedItems.filter((item) => item.name.toLowerCase().includes(normalizedQuery));
}
