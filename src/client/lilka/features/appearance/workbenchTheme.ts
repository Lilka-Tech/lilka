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
    bg: '#fbfaff',
    bg2: '#f7f4fb',
    bg3: '#f0edf5',
    panel: '#ffffff',
    border: '#e7e1ed',
    borderStrong: '#d8d0df',
    fg: '#2e2935',
    fg2: '#5a5363',
    fg3: '#7c7485',
    fg4: '#a79faf',
    accent: '#8f46c7',
    accent2: '#7a37b0',
    accentSoft: '#f1e4f8',
    ok: '#2f8a50',
    run: '#9a6a12',
    err: '#c43838',
    info: '#3574b7',
  },
  dark: {
    bg: '#282a36',
    bg2: '#2c2e3b',
    bg3: '#303241',
    panel: '#303241',
    border: '#44475a',
    borderStrong: '#646775',
    fg: '#f8f8f2',
    fg2: '#cacbc9',
    fg3: '#a1a1a3',
    fg4: '#7f8185',
    accent: '#bd93f9',
    accent2: '#c5a1f8',
    accentSoft: '#494161',
    ok: '#50fa7b',
    run: '#f1fa8c',
    err: '#ff5555',
    info: '#8be9fd',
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
