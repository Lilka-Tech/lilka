const UNIT_MS: Record<string, number> = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/**
 * Parse a duration string like "30m", "2h", or "1d" into milliseconds.
 * Returns null if the format is invalid.
 */
export function parseDuration(input: string): number | null {
  const match = input.match(/^(\d+)([mhd])$/);
  if (!match) return null;

  const value = Number.parseInt(match[1], 10);
  const unit = match[2];
  const multiplier = UNIT_MS[unit];

  if (!multiplier || value <= 0) return null;

  return value * multiplier;
}
