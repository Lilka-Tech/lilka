/**
 * Pure derivation of per-advisor synthetic tool names.
 *
 * Each advisor agent "publishes" exactly one tool named `ask_advisor_<slug>` where `<slug>`
 * is derived from the agent name. The tool identity FIXES which advisor is consulted — there
 * is no runtime advisor selection and no allow-list. Callers grant/deny each advisor tool
 * through ordinary tool permissions (`ToolCallPermissionKind.ADVISOR`).
 *
 * Agent names are unique per scope, so slugs are normally unique. As a deterministic defense
 * against residual collisions (e.g. identical names across projects, or transient states), a
 * short id suffix (`_<id6>`) is appended ONLY when a collision would otherwise occur.
 *
 * This module is intentionally dependency-free so it can be shared by the capability catalog,
 * permission validation, the tool-set builder, and stream interception without cycles.
 */

export const ADVISOR_TOOL_PREFIX = 'ask_advisor_';

/** Number of leading id characters used for collision disambiguation (matches displayName convention). */
const ID_SUFFIX_LENGTH = 6;

export interface AdvisorAgentLike {
  id: string;
  name: string;
}

/** True when `name` is a synthetic advisor tool name (`ask_advisor_<slug>`). */
export function isAdvisorToolName(name: string): boolean {
  // Require at least one slug character after the prefix.
  return name.startsWith(ADVISOR_TOOL_PREFIX) && name.length > ADVISOR_TOOL_PREFIX.length;
}

/**
 * Normalizes an agent name into a tool-name-safe slug: lowercase, non-alphanumerics collapsed
 * to single underscores, leading/trailing underscores trimmed. Empty/degenerate names fall
 * back to `advisor` so the tool name is always well-formed.
 */
export function slugifyAdvisorName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  return slug || 'advisor';
}

/** Short, stable id fragment used for collision disambiguation. */
function idSuffix(id: string): string {
  return id.replace(/-/g, '').slice(0, ID_SUFFIX_LENGTH);
}

/**
 * Derives the base advisor tool name (no disambiguation): `ask_advisor_<slug>`.
 * Prefer {@link advisorToolNamesFor} when generating for a set, so collisions can be resolved.
 */
export function advisorToolName(agent: AdvisorAgentLike): string {
  return `${ADVISOR_TOOL_PREFIX}${slugifyAdvisorName(agent.name)}`;
}

/** Disambiguated advisor tool name that always includes the id suffix. */
export function advisorToolNameWithId(agent: AdvisorAgentLike): string {
  return `${ADVISOR_TOOL_PREFIX}${slugifyAdvisorName(agent.name)}_${idSuffix(agent.id)}`;
}

/**
 * Derives tool names for a set of advisor agents, guaranteeing uniqueness. When two agents
 * would produce the same base name, ALL colliding agents get the id-suffixed form so the
 * mapping stays deterministic regardless of input order. Returns a map keyed by agent id.
 */
export function advisorToolNamesFor(agents: readonly AdvisorAgentLike[]): Map<string, string> {
  const baseCounts = new Map<string, number>();
  for (const agent of agents) {
    const base = advisorToolName(agent);
    baseCounts.set(base, (baseCounts.get(base) ?? 0) + 1);
  }
  const result = new Map<string, string>();
  for (const agent of agents) {
    const base = advisorToolName(agent);
    result.set(agent.id, (baseCounts.get(base) ?? 0) > 1 ? advisorToolNameWithId(agent) : base);
  }
  return result;
}
