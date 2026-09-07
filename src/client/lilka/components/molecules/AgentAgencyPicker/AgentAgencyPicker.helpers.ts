export type PickerKind = 'agent' | 'agency';

export interface PickerEntry {
  kind: PickerKind;
  id: string;
  name: string;
  /** Single-line description (e.g. "Pesquisador" or "4 steps"). */
  role: string;
  emoji?: string | null;
  color: string;
  avatar: string;
}

export const GENERAL_ASSISTANT_AGENT_NAMES = ['Assistente Geral', 'Lilka', 'General Assistant'] as const;
export const TURBO_AGENT_NAMES = ['Turbo'] as const;

const AGENT_GLYPHS = ['A', 'AI', 'L', 'LM', 'AG'];

/** Stable string hash -> 32-bit unsigned int (FNV-1a). */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}

export function deriveColor(_id: string, kind: PickerKind): string {
  return kind === 'agency' ? 'oklch(0.9 0.08 185)' : 'oklch(0.9 0.08 285)';
}

export function deriveAvatar(id: string, kind: PickerKind): string {
  if (kind === 'agency') return 'AG';
  return AGENT_GLYPHS[hash(id) % AGENT_GLYPHS.length] ?? 'AI';
}

export function buildEntry(args: { id: string; name: string; role: string; kind: PickerKind; emoji?: string | null }): PickerEntry {
  return {
    kind: args.kind,
    id: args.id,
    name: args.name,
    role: args.role,
    emoji: args.emoji ?? null,
    color: deriveColor(args.id, args.kind),
    avatar: args.emoji?.trim() || deriveAvatar(args.id, args.kind),
  };
}

export function findDefaultChatAgent<T extends { id: string; name: string }>(agents: T[]): T | null {
  for (const defaultName of GENERAL_ASSISTANT_AGENT_NAMES) {
    const match = agents.find((agent) => agent.name.toLowerCase() === defaultName.toLowerCase());
    if (match) return match;
  }
  return null;
}

/** Existing conversations retain their target; only drafts may choose an available default. */
export function resolveChatAgentSelection(agents: Array<{ id: string }>, selectedId: string | null, conversationTargetId?: string | null): string | null {
  if (conversationTargetId !== undefined) return conversationTargetId;
  if (agents.length === 0) return null;
  if (selectedId && agents.some((agent) => agent.id === selectedId)) return selectedId;
  return agents[0]?.id ?? null;
}

export function findTurboAgent<T extends { id: string; name: string }>(agents: T[]): T | null {
  for (const turboName of TURBO_AGENT_NAMES) {
    const match = agents.find((agent) => agent.name.toLowerCase() === turboName.toLowerCase());
    if (match) return match;
  }
  return null;
}

export function isBuiltInChatAgent(agent: { name: string }): boolean {
  return [...GENERAL_ASSISTANT_AGENT_NAMES, ...TURBO_AGENT_NAMES].some((candidate) => candidate.toLowerCase() === agent.name.toLowerCase());
}

export function displayChatAgentName(name: string | null | undefined): string {
  if (!name) return 'Assistente Geral';
  return GENERAL_ASSISTANT_AGENT_NAMES.some((candidate) => candidate.toLowerCase() === name.toLowerCase()) ? 'Assistente Geral' : name;
}
