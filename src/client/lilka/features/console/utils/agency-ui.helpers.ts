/** Deterministic OKLCH palette (8 hues) — good contrast on light/dark. */
const AGENT_PALETTE = [
  'oklch(0.62 0.16 30)',
  'oklch(0.62 0.16 75)',
  'oklch(0.62 0.16 130)',
  'oklch(0.6 0.14 175)',
  'oklch(0.6 0.16 230)',
  'oklch(0.58 0.18 280)',
  'oklch(0.62 0.18 320)',
  'oklch(0.6 0.16 0)',
] as const;

/** djb2-ish hash so the same agentId always maps to the same swatch. */
function hashString(value: string): number {
  let h = 5381;
  for (let i = 0; i < value.length; i++) {
    h = ((h << 5) + h + value.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function pickAgentColor(agentId: string | null | undefined): string {
  if (!agentId) return AGENT_PALETTE[0];
  return AGENT_PALETTE[hashString(agentId) % AGENT_PALETTE.length];
}

export function pickAgentAvatar(name: string | null | undefined): string {
  if (!name) return '?';
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

/** Synthetic node ids — never collide with backend uuids. */
export const SYNTHETIC_START_ID = '__start__';
export const SYNTHETIC_END_ID = '__end__';
