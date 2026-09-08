import { execFileSync } from 'node:child_process';
import type { PidResolver } from './targeted-mac.strategy';

/**
 * Default macOS PID resolver: maps an app name to the PID of its running
 * process. Uses `pgrep -x` (exact process-name match) first, then a looser
 * `pgrep -f` fallback. Returns null when the app can't be found or no name was
 * given (frontmost/unknown), which routes the strategy to its fallback.
 *
 * Resolution is best-effort and synchronous (pgrep is fast); failures never
 * throw. A short-lived cache avoids repeated spawns within a burst of actions.
 */
export function createPgrepPidResolver(ttlMs = 2_000): PidResolver {
  const cache = new Map<string, { pid: number | null; at: number }>();

  return (appName: string | undefined): number | null => {
    if (!appName || !appName.trim()) return null;
    const key = appName.trim();
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && now - hit.at < ttlMs) return hit.pid;

    const pid = lookup(key);
    cache.set(key, { pid, at: now });
    return pid;
  };
}

function lookup(appName: string): number | null {
  // Exact process-name match (e.g. "Calculator", "Music", "Finder").
  const exact = tryPgrep(['-x', appName]);
  if (exact !== null) return exact;
  // Looser match against the full command line for apps whose process name
  // differs from the display name.
  return tryPgrep(['-f', appName]);
}

function tryPgrep(args: string[]): number | null {
  try {
    const out = execFileSync('pgrep', args, { encoding: 'utf8', timeout: 2_000 });
    const first = out
      .split(/\s+/)
      .map((s) => Number.parseInt(s, 10))
      .find((n) => Number.isInteger(n) && n > 0);
    return first ?? null;
  } catch {
    // pgrep exits non-zero when there is no match; treat as "not found".
    return null;
  }
}
