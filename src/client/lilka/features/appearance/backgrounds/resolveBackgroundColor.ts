/** Accent family only — avoids semantic info/ok (blue/green) in decorative backgrounds. */
const THEME_BACKGROUND_TOKENS = ['--lk-accent', '--lk-accent-2', '--lk-accent'] as const;

function normalizeHex(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return trimmed.slice(0, 7);
}

function rgbStringToHex(rgb: string): string | null {
  const channels = rgb.match(/[\d.]+/g);
  if (!channels || channels.length < 3) return null;
  return `#${channels
    .slice(0, 3)
    .map((value) => Math.round(Number(value)).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Resolve any authored CSS color (hex, rgb, oklch, color-mix, var()) to #rrggbb. */
export function cssColorToHex(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return normalizeHex(trimmed);
  if (typeof document === 'undefined') return fallback;

  const probe = document.createElement('div');
  probe.style.display = 'none';
  probe.style.backgroundColor = trimmed.startsWith('var(') ? trimmed : trimmed;
  document.documentElement.appendChild(probe);
  const computed = getComputedStyle(probe).backgroundColor.trim();
  document.documentElement.removeChild(probe);
  return rgbStringToHex(computed) ?? fallback;
}

function readCssColorToken(varName: string, fallback: string): string {
  return cssColorToHex(`var(${varName})`, fallback);
}

export function readThemeBackgroundPaletteFromTokens(tokens: Record<string, string>, count = 3): string[] {
  const fallback = readCssColorToken('--lk-accent', '#6b6b6b');
  const resolved = THEME_BACKGROUND_TOKENS.map((token) => {
    const authored = tokens[token]?.trim();
    if (authored) return cssColorToHex(authored, readCssColorToken(token, fallback));
    return readCssColorToken(token, fallback);
  });
  const out: string[] = [];
  for (let index = 0; index < count; index += 1) {
    out.push(resolved[index % resolved.length] ?? fallback);
  }
  return out;
}

/** Palette for animated backgrounds — always derived from the active theme tokens. */
export function readThemeBackgroundPalette(count = 3): string[] {
  const fallback = '#6b6b6b';
  const resolved = THEME_BACKGROUND_TOKENS.map((token) => readCssColorToken(token, fallback));
  const out: string[] = [];
  for (let index = 0; index < count; index += 1) {
    out.push(resolved[index % resolved.length] ?? fallback);
  }
  return out;
}

/** Resolves Lilka theme tokens or hex strings to a hex color for WebGL/canvas props. */
export function resolveBackgroundColor(input: string, fallback?: string): string {
  const defaultFallback = fallback ?? readCssColorToken('--lk-accent', '#6b6b6b');
  const trimmed = input.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return normalizeHex(trimmed);
  const tokenMatch = trimmed.match(/^var\((--[^)]+)\)$/);
  if (tokenMatch) {
    return readCssColorToken(tokenMatch[1], defaultFallback);
  }
  return cssColorToHex(trimmed, defaultFallback);
}

export function resolveBackgroundColors(colors: string[], count = 3): string[] {
  const resolved = colors.map((color) => resolveBackgroundColor(color));
  while (resolved.length < count) resolved.push(resolved[resolved.length - 1] ?? readCssColorToken('--lk-accent', '#6b6b6b'));
  return resolved.slice(0, count);
}
