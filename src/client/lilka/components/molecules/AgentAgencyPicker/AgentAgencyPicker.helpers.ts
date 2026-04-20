export type PickerKind = 'agent' | 'agency';

export interface PickerEntry {
  kind: PickerKind;
  id: string;
  name: string;
  /** Single-line description (e.g. "Pesquisador" or "4 agentes"). */
  role: string;
  /** OKLCH avatar tile colour (deterministic per id). */
  color: string;
  /** Single glyph rendered inside the avatar tile. */
  avatar: string;
}

const AGENT_GLYPHS = ['◐', '◑', '◒', '◓', '◢', '◣', '◤', '◥', '◧', '◨', '◩', '◪', '◉'];

/** Stable string hash → 32-bit unsigned int (FNV-1a). */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}

/**
 * Derive a stable OKLCH colour from an entity id. Lightness/chroma are fixed
 * to match the mock palette; only hue rotates so colours stay tasteful.
 */
export function deriveColor(id: string, kind: PickerKind): string {
  if (kind === 'agency') {
    // Match the mock — agencies use the global accent so they read as "groups"
    return 'var(--lk-accent)';
  }
  const hue = hash(id) % 360;
  return `oklch(0.62 0.15 ${hue})`;
}

/**
 * Pick a deterministic glyph for an agent. Agencies always use `◫` to read
 * as "container of agents" (matches the mock).
 */
export function deriveAvatar(id: string, kind: PickerKind): string {
  if (kind === 'agency') return '◫';
  return AGENT_GLYPHS[hash(id) % AGENT_GLYPHS.length] ?? '◐';
}

export function buildEntry(args: { id: string; name: string; role: string; kind: PickerKind }): PickerEntry {
  return {
    kind: args.kind,
    id: args.id,
    name: args.name,
    role: args.role,
    color: deriveColor(args.id, args.kind),
    avatar: deriveAvatar(args.id, args.kind),
  };
}
