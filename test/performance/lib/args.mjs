// Minimal CLI flag parser shared by the performance suites.
//
// Supports: --flag, --key=value, --key value. Unknown flags are preserved.
// Keeps every suite's front-door consistent without pulling in a dependency.

/**
 * @param {string[]} [argv]
 * @returns {{ has: (name: string) => boolean, get: (name: string, fallback?: string) => string|undefined, number: (name: string, fallback?: number) => number|undefined, raw: Record<string, string|boolean> }}
 */
export function parseArgs(argv = process.argv.slice(2)) {
  /** @type {Record<string, string|boolean>} */
  const raw = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const body = token.slice(2);
    const eq = body.indexOf('=');
    if (eq !== -1) {
      raw[body.slice(0, eq)] = body.slice(eq + 1);
    } else {
      const next = argv[index + 1];
      if (next && !next.startsWith('--')) {
        raw[body] = next;
        index += 1;
      } else {
        raw[body] = true;
      }
    }
  }
  return {
    raw,
    has: (name) => name in raw,
    get: (name, fallback) => (name in raw ? String(raw[name]) : fallback),
    number: (name, fallback) => {
      if (!(name in raw)) return fallback;
      const value = Number(raw[name]);
      return Number.isFinite(value) ? value : fallback;
    },
  };
}
