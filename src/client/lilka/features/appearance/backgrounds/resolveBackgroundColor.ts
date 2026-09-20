/** Resolves Lilka theme tokens or hex strings to a hex color for WebGL/canvas props. */
export function resolveBackgroundColor(input: string, fallback = '#8f46c7'): string {
  const trimmed = input.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) {
    if (trimmed.length === 4) {
      const [, r, g, b] = trimmed;
      return `#${r}${r}${g}${g}${b}${b}`;
    }
    return trimmed.slice(0, 7);
  }
  const tokenMatch = trimmed.match(/^var\((--[^)]+)\)$/);
  if (tokenMatch && typeof document !== 'undefined') {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(tokenMatch[1]).trim();
    if (/^#[0-9a-f]{3,8}$/i.test(raw)) return resolveBackgroundColor(raw, fallback);
    if (/^rgb/i.test(raw)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = raw;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      }
    }
  }
  return fallback;
}

export function resolveBackgroundColors(colors: string[], count = 3): string[] {
  const resolved = colors.map((color) => resolveBackgroundColor(color));
  while (resolved.length < count) resolved.push(resolved[resolved.length - 1] ?? '#8f46c7');
  return resolved.slice(0, count);
}
