export type WorkbenchThemeMode = 'light' | 'dark';

export const LILKA_MONACO_THEME_ID = 'lilka-workbench';

export interface WorkbenchThemeSnapshot {
  bg: string;
  bg2: string;
  bg3: string;
  panel: string;
  border: string;
  borderStrong: string;
  fg: string;
  fg2: string;
  fg3: string;
  fg4: string;
  accent: string;
  accent2: string;
  accentSoft: string;
  ok: string;
  run: string;
  err: string;
  info: string;
}

const FALLBACKS: Record<WorkbenchThemeMode, WorkbenchThemeSnapshot> = {
  light: {
    bg: '#f2f6f9',
    bg2: '#e9eff4',
    bg3: '#dfe8ee',
    panel: '#ffffff',
    border: '#d9e3ea',
    borderStrong: '#c3d1da',
    fg: '#17242f',
    fg2: '#3f5361',
    fg3: '#52657a',
    fg4: '#5f7284',
    accent: '#1e3a4f',
    accent2: '#2c5570',
    accentSoft: '#e3edf3',
    ok: '#2c724f',
    run: '#8a5e18',
    err: '#b3453e',
    info: '#2f6f8f',
  },
  dark: {
    bg: '#0e1720',
    bg2: '#131f2a',
    bg3: '#1a2a37',
    panel: '#131f2a',
    border: '#243442',
    borderStrong: '#33485a',
    fg: '#e6eef4',
    fg2: '#b3c2cd',
    fg3: '#7e93a2',
    fg4: '#748999',
    accent: '#6ea3c9',
    accent2: '#8bbadb',
    accentSoft: '#14293a',
    ok: '#4fae7c',
    run: '#d4a44a',
    err: '#e06c64',
    info: '#6fb3d6',
  },
};

function normalizeWorkbenchColor(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed;
  if (/^rgba?\(/i.test(trimmed) || /^hsla?\(/i.test(trimmed)) return trimmed;
  if (/^oklch\(/i.test(trimmed) || /^oklab\(/i.test(trimmed) || /^lab\(/i.test(trimmed) || /^lch\(/i.test(trimmed)) return trimmed;
  return fallback;
}

/** Resolve a theme CSS variable to a concrete color Monaco and canvas can consume. */
function readResolvedCssColor(varName: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const root = document.documentElement;
  const authored = root.style.getPropertyValue(varName).trim() || getComputedStyle(root).getPropertyValue(varName).trim();
  const direct = normalizeWorkbenchColor(authored, '');
  if (direct && !/^oklch\(|^oklab\(|^lch\(|^lab\(/i.test(direct)) return direct;

  const probe = document.createElement('div');
  probe.style.display = 'none';
  probe.style.backgroundColor = `var(${varName})`;
  root.appendChild(probe);
  const computed = getComputedStyle(probe).backgroundColor.trim();
  root.removeChild(probe);
  const resolved = normalizeWorkbenchColor(computed, fallback);
  if (/^oklch\(|^oklab\(|^lch\(|^lab\(/i.test(resolved)) return fallback;
  return resolved;
}

export function readWorkbenchThemeSnapshot(mode: WorkbenchThemeMode): WorkbenchThemeSnapshot {
  const fallback = FALLBACKS[mode];
  return {
    bg: readResolvedCssColor('--lk-bg-solid', fallback.bg),
    bg2: readResolvedCssColor('--lk-bg-2-solid', fallback.bg2),
    bg3: readResolvedCssColor('--lk-bg-3-solid', fallback.bg3),
    panel: readResolvedCssColor('--lk-panel-solid', fallback.panel),
    border: readResolvedCssColor('--lk-border', fallback.border),
    borderStrong: readResolvedCssColor('--lk-border-strong', fallback.borderStrong),
    fg: readResolvedCssColor('--lk-fg', fallback.fg),
    fg2: readResolvedCssColor('--lk-fg-2', fallback.fg2),
    fg3: readResolvedCssColor('--lk-fg-3', fallback.fg3),
    fg4: readResolvedCssColor('--lk-fg-4', fallback.fg4),
    accent: readResolvedCssColor('--lk-accent', fallback.accent),
    accent2: readResolvedCssColor('--lk-accent-2', fallback.accent2),
    accentSoft: readResolvedCssColor('--lk-accent-soft', fallback.accentSoft),
    ok: readResolvedCssColor('--lk-ok', fallback.ok),
    run: readResolvedCssColor('--lk-run', fallback.run),
    err: readResolvedCssColor('--lk-err', fallback.err),
    info: readResolvedCssColor('--lk-info', fallback.info),
  };
}

function expandShortHex(value: string): string {
  if (value.length !== 4 && value.length !== 5) return value;
  const [, r, g, b, a] = value;
  return `#${r}${r}${g}${g}${b}${b}${a ? `${a}${a}` : ''}`;
}

export function colorWithAlpha(color: string, alpha: number, fallback: string): string {
  const hex = expandShortHex(color.trim());
  const hexMatch = hex.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (hexMatch) {
    const raw = hexMatch[1];
    const r = Number.parseInt(raw.slice(0, 2), 16);
    const g = Number.parseInt(raw.slice(2, 4), 16);
    const b = Number.parseInt(raw.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  const rgbMatch = color.match(/^rgba?\(([^)]+)\)$/i);
  const channels = rgbMatch?.[1]?.match(/[\d.]+/g);
  if (channels && channels.length >= 3) return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${alpha})`;
  return fallback;
}

export function monacoColorWithAlpha(color: string, alpha: number, fallback: string): string {
  const hex = expandShortHex(color.trim());
  const hexMatch = hex.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!hexMatch) return fallback;
  const alphaHex = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${hexMatch[1]}${alphaHex}`;
}

/** Monaco only accepts #hex and rgb(a) in theme definitions — never oklch/lab. */
export function monacoEditorColor(color: string, fallback: string): string {
  const trimmed = color.trim();
  if (/^oklch\(|^oklab\(|^lch\(|^lab\(/i.test(trimmed)) return fallback;
  if (/^#([0-9a-f]{3,8})$/i.test(trimmed)) return trimmed;
  if (/^rgba?\(/i.test(trimmed)) return trimmed;
  return fallback;
}

export function monacoTokenColor(color: string, fallback: string): string {
  const trimmed = color.trim();
  if (/^oklch\(|^oklab\(|^lch\(|^lab\(/i.test(trimmed)) {
    return fallback.replace(/^#/, '');
  }
  const hex = expandShortHex(trimmed);
  const hexMatch = hex.match(/^#([0-9a-f]{6})/i);
  if (hexMatch) return hexMatch[1];
  return fallback.replace(/^#/, '');
}
