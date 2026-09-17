export const PORTABLE_OWNED_PATHS = {
  manifest: 'lilka.json',
  instructions: 'agents.md',
  skills: 'skills',
  guides: 'guides',
  lilkaAgents: 'lilka-agents',
  agencies: 'agencies',
  agencyTasks: 'agency-tasks',
  conversations: 'conversations',
  memories: 'memories',
} as const;

export type PortableOwnedArea = keyof typeof PORTABLE_OWNED_PATHS;

export function isLilkaOwnedPath(relativePath: string): boolean {
  const normalized = relativePath.replaceAll('\\', '/').replace(/^\.\//, '');
  return Object.values(PORTABLE_OWNED_PATHS).some((owned) => normalized === owned || normalized.startsWith(`${owned}/`));
}
