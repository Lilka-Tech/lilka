import type { CSSProperties } from 'react';

/** Theme tokens that paint large surfaces — always rendered solid opaque. */
export const THEME_SURFACE_TO_SOLID: Record<string, string> = {
  '--lk-bg': '--lk-bg-solid',
  '--lk-bg-2': '--lk-bg-2-solid',
  '--lk-bg-3': '--lk-bg-3-solid',
  '--lk-panel': '--lk-panel-solid',
};

export function glassColorMix(opaque: string, fillPercent: number): string {
  return `color-mix(in oklab, ${opaque} ${fillPercent}%, transparent)`;
}

/** Maps theme surface tokens to opaque solid bases and `--lk-*` paints (no glass transparency). */
export function applyThemeSurfaceTokens(root: HTMLElement, tokens: Record<string, string>): string[] {
  const applied: string[] = [];

  for (const [token, value] of Object.entries(tokens)) {
    const solidToken = THEME_SURFACE_TO_SOLID[token];
    if (solidToken) {
      root.style.setProperty(solidToken, value);
      applied.push(solidToken);
      root.style.setProperty(token, value);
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
  };
}
