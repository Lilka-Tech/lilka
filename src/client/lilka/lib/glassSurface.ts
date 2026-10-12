import type { CSSProperties } from 'react';

/** Theme tokens that paint large surfaces — stored opaque, exposed to UI as frosted glass. */
export const THEME_SURFACE_TO_SOLID: Record<string, string> = {
  '--lk-bg': '--lk-bg-solid',
  '--lk-bg-2': '--lk-bg-2-solid',
  '--lk-bg-3': '--lk-bg-3-solid',
  '--lk-panel': '--lk-panel-solid',
};

const GLASS_FILL_BY_SURFACE: Record<string, number> = {
  '--lk-bg': 52,
  '--lk-bg-2': 56,
  '--lk-bg-3': 60,
  '--lk-panel': 54,
};

export function glassColorMix(opaque: string, fillPercent: number): string {
  return `color-mix(in oklab, ${opaque} ${fillPercent}%, transparent)`;
}

/** Maps theme surface tokens to solid bases + translucent `--lk-*` paints. */
export function applyThemeSurfaceTokens(root: HTMLElement, tokens: Record<string, string>): string[] {
  const applied: string[] = [];

  for (const [token, value] of Object.entries(tokens)) {
    const solidToken = THEME_SURFACE_TO_SOLID[token];
    if (solidToken) {
      root.style.setProperty(solidToken, value);
      applied.push(solidToken);
      const fill = GLASS_FILL_BY_SURFACE[token] ?? 52;
      root.style.setProperty(token, glassColorMix(value, fill));
      applied.push(token);
      continue;
    }
    root.style.setProperty(token, value);
    applied.push(token);
  }

  return applied;
}

export function glassSurfaceStyle(token: '--lk-bg' | '--lk-bg-2' | '--lk-bg-3' | '--lk-panel' = '--lk-bg'): CSSProperties {
  return {
    background: `var(${token})`,
    WebkitBackdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
    backdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  };
}
