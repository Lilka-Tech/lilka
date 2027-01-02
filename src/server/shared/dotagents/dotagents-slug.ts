export const DOTAGENTS_DIR = '.agents' as const;
export const AGENTS_MD_CANONICAL_FILENAME = 'agents.md' as const;
export const AGENTS_MD_READ_CANDIDATES = ['agents.md'] as const;

export const DOTAGENTS_LAYOUT = {
  // Portable memory & work layers
  agentsMd: AGENTS_MD_CANONICAL_FILENAME,
  /** Portable memory home: declarative policy, brief, domains and work. */
  memoryDir: 'memories',
  /** Pre-pluralization memory folder, safely migrated into `memories/` on sight. */
  legacyMemoryDir: 'memory',
  memoryMainFile: 'memory.md',
  memoryConfigFile: 'memories/config.yaml',
  memoryBriefFile: 'memories/brief.md',
  memoryFactsDir: 'facts',
  memoryDomainsDir: 'memories/domains',
  memoryDomainsOverviewFile: 'memories/domains/overview.md',
  memoryChroniclesDir: 'memories/chronicles',
  memoryChroniclesConsolidatedDir: 'memories/chronicles/consolidated',
  memoryWorkDir: 'memories/work',
  memoryWorkOverviewFile: 'memories/work/overview.md',
  memoryWorkHistoryFile: 'memories/work/overview.md',
  memoryHooksFile: 'hooks/memory.yaml',
  factsDir: 'facts',
  chroniclesDir: 'chronicles',
  chroniclesConsolidatedDir: 'chronicles/consolidated',
  domainsDir: 'domains',
  domainsOverviewFile: 'domains/overview.md',
  skillsDir: 'skills',
  workDir: 'work',
  // Operational configs & artifacts (100% vendor-neutral, zero "lilka" prefix)
  configFile: 'config.yaml',
  projectsFile: 'projects.yaml',
  mcpYaml: 'mcp.yaml',
  agentsDir: 'agents',
  linesDir: 'lines',
  commandsDir: 'commands',
  templatesDir: 'templates',
  hooksDir: 'hooks',
  triggersDir: 'triggers',
  toolsDir: 'tools',
  knowledgeDir: 'knowledges',
  legacyKnowledgeDir: 'knowledge',
  pluginsDir: 'plugins',
  evalsDir: 'evals',
  evalSignalsDir: 'evals/signals',
  evalSuitesDir: 'evals/suites',
  evalProposalsDir: 'evals/proposals',
  standaloneTasksDir: 'tasks',
  taskCommentsDir: 'comments',
  // Resource entry filenames
  agentFile: 'AGENT.md',
  agencyFile: 'agency.yaml',
  agencyInstructionsFile: 'instructions.md',
  agencyConversationProcessingFile: 'conversation-processing.yaml',
  skillFile: 'SKILL.md',
  skillToolFile: 'tool.yaml',
  toolPackFile: 'pack.yaml',
  knowledgeLabFile: 'lab.yaml',
  pluginFile: 'plugin.yaml',
} as const;

export type DotAgentsScopeKind = 'user' | 'project' | 'subproject';

export interface ScopedResourceRef {
  scope: DotAgentsScopeKind | null;
  slug: string;
}

const STRICT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLLISION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:_[2-9][0-9]*|_1[0-9]+)?$/;

export function toDotAgentsSlug(input: string, maxLength = 80, fallback = 'unnamed'): string {
  const normalized = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  const truncated = normalized.slice(0, maxLength).replace(/-+$/g, '');
  return truncated || fallback;
}

export function toTitleSlug(title: string | null | undefined, fallback = 'sem-titulo', maxLength = 72): string {
  const firstLine = (title ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return toDotAgentsSlug(firstLine ?? '', maxLength, fallback);
}

export function isValidDotAgentsSlug(value: string, options: { allowCollisionSuffix?: boolean } = {}): boolean {
  if (!value || value.length > 96) return false;
  return options.allowCollisionSuffix ? COLLISION_SLUG_PATTERN.test(value) : STRICT_SLUG_PATTERN.test(value);
}

export function resolveUniqueSlug(baseSlug: string, existingNames: Iterable<string>): string {
  const normalizedBase = toDotAgentsSlug(baseSlug, 72, 'sem-titulo');
  const taken = new Set<string>();
  for (const name of existingNames) {
    taken.add(name.toLowerCase());
  }
  if (!taken.has(normalizedBase)) return normalizedBase;
  let suffix = 2;
  while (taken.has(`${normalizedBase}_${suffix}`)) {
    suffix += 1;
  }
  return `${normalizedBase}_${suffix}`;
}

export function resolveUniqueFolderName(baseSlug: string, existingNames: Iterable<string>): string {
  return resolveUniqueSlug(baseSlug, existingNames);
}

export function parseScopedRef(reference: string): ScopedResourceRef {
  const trimmed = reference.trim();
  const colonIndex = trimmed.indexOf(':');
  if (colonIndex > 0) {
    const prefix = trimmed.slice(0, colonIndex).toLowerCase();
    const rest = trimmed.slice(colonIndex + 1).trim();
    if (prefix === 'global' || prefix === 'user') return { scope: 'user', slug: rest };
    if (prefix === 'project') return { scope: 'project', slug: rest };
    if (prefix === 'subproject') return { scope: 'subproject', slug: rest };
  }
  return { scope: null, slug: trimmed };
}

export function formatScopedRef(scope: DotAgentsScopeKind | null, slug: string): string {
  if (!scope) return slug;
  const prefix = scope === 'user' ? 'global' : scope;
  return `${prefix}:${slug}`;
}
