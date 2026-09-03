import type { AccessibilityTreeResult, AxNode } from '../types';
import type { AccessibilityProvider } from './accessibility.provider';
import { isActionableRole, normalizeRole } from './role-normalization';

type ExecAsync = (command: string, options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;

/**
 * Field separator and record separator used by the AppleScript emitter below.
 * AppleScript's native record->text coercion is lossy and locale-dependent, so
 * instead of returning nested records we emit one line per element with a
 * fixed, delimiter-based schema that parses deterministically:
 *
 *   <depth>\u001f<role>\u001f<name>\u001f<value>\u001f<x>\u001f<y>\u001f<w>\u001f<h>
 *
 * Lines are ordered depth-first (pre-order), so the tree is reconstructed from
 * the depth column without needing explicit parent references.
 */
const FS = '\u001f';
const RS = '\n';

export class MacAccessibilityProvider implements AccessibilityProvider {
  constructor(private readonly execAsync: ExecAsync) {}

  async getTree(appName: string | undefined, maxDepth: number): Promise<AccessibilityTreeResult> {
    const app = appName ?? 'frontmost';
    const appTarget = appName ? `application process "${appName.replace(/"/g, '\\"')}"` : 'first application process whose frontmost is true';

    const script = this.buildScript(appTarget, maxDepth);

    try {
      const { stdout } = await this.execAsync(`osascript -e '${script.replace(/'/g, "'\"'\"'")}'`, { timeout: 15000 });
      const tree = parseAxLines(stdout);
      if (!tree) {
        return { ok: false, source: 'ax', app, error: 'No accessible window found or accessibility permission not granted' };
      }
      return { ok: true, source: 'ax', app, tree };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to read accessibility tree';
      return { ok: false, source: 'ax', app, error: message };
    }
  }

  private buildScript(appTarget: string, maxDepth: number): string {
    // Emits depth-prefixed, FS-delimited lines (see FS/RS docs above). Wrapped in
    // System Events so accessibility vocabulary resolves.
    return `use scripting additions
on emit(elem, depth, maxD)
  tell application "System Events"
    set outLines to ""
    set r to ""
    set n to ""
    set v to ""
    set px to ""
    set py to ""
    set sw to ""
    set sh to ""
    try
      set r to role of elem as text
    end try
    try
      set t to title of elem
      if t is not missing value then set n to t as text
    end try
    if n is "" then
      try
        set d to description of elem
        if d is not missing value then set n to d as text
      end try
    end if
    try
      set vv to value of elem
      if vv is not missing value then set v to vv as text
    end try
    try
      set {a, b} to position of elem
      set px to a as text
      set py to b as text
      set {c, d2} to size of elem
      set sw to c as text
      set sh to d2 as text
    end try
    set outLines to (depth as text) & "${FS}" & r & "${FS}" & n & "${FS}" & v & "${FS}" & px & "${FS}" & py & "${FS}" & sw & "${FS}" & sh & "${RS}"
    if depth < maxD then
      try
        set kids to UI elements of elem
        repeat with k in kids
          set outLines to outLines & my emit(k, depth + 1, maxD)
        end repeat
      end try
    end if
    return outLines
  end tell
end emit

tell application "System Events"
  set targetProc to ${appTarget}
  set frontWin to missing value
  try
    set frontWin to window 1 of targetProc
  end try
  if frontWin is missing value then return ""
  return my emit(frontWin, 0, ${maxDepth})
end tell`;
  }
}

/**
 * Parse the depth-prefixed FS-delimited lines produced by the AppleScript
 * emitter into a nested `AxNode` tree. Exported for unit testing without a Mac.
 */
export function parseAxLines(stdout: string): AxNode | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;

  type Parsed = { depth: number; node: AxNode };
  const parsed: Parsed[] = [];

  for (const line of lines) {
    const cols = line.split(FS);
    if (cols.length < 8) continue;
    const [depthStr, roleRaw, name, value, xStr, yStr, wStr, hStr] = cols;
    const depth = Number.parseInt(depthStr, 10);
    if (Number.isNaN(depth)) continue;

    const role = normalizeRole(roleRaw);
    const node: AxNode = { role, actionable: isActionableRole(role) };
    if (name) node.name = name;
    if (value) node.value = value;

    const x = Number.parseFloat(xStr);
    const y = Number.parseFloat(yStr);
    const w = Number.parseFloat(wStr);
    const h = Number.parseFloat(hStr);
    if (![x, y, w, h].some((n) => Number.isNaN(n))) {
      node.bounds = { x, y, width: w, height: h };
    }

    parsed.push({ depth, node });
  }

  if (parsed.length === 0) return null;

  // Reconstruct the tree from the pre-order depth column using a running stack.
  const root = parsed[0].node;
  const stack: Parsed[] = [parsed[0]];
  for (let i = 1; i < parsed.length; i++) {
    const current = parsed[i];
    while (stack.length > 0 && stack[stack.length - 1].depth >= current.depth) {
      stack.pop();
    }
    const parent = stack.length > 0 ? stack[stack.length - 1].node : root;
    if (!parent.children) parent.children = [];
    parent.children.push(current.node);
    stack.push(current);
  }

  return root;
}
