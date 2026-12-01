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
const BUDGET_EXCEEDED = 'LILKA_AX_BUDGET_EXCEEDED';
const ENCODED_HEADER = 'LILKA_AX_V2';

export class MacAccessibilityProvider implements AccessibilityProvider {
  constructor(private readonly execAsync: ExecAsync) {}

  async getTree(appName: string | undefined, maxDepth: number): Promise<AccessibilityTreeResult> {
    const startedAt = Date.now();
    const app = appName ?? 'frontmost';
    if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 32)
      return { ok: false, source: 'ax', app, error: 'Invalid accessibility depth', coverageIncomplete: true };
    const appTarget = appName ? `application process "${appName.replace(/"/g, '\\"')}"` : 'first application process whose frontmost is true';

    const script = this.buildScript(appTarget, maxDepth);

    try {
      const { stdout } = await this.execAsync(`exec osascript -e '${script.replace(/'/g, "'\"'\"'")}'`, { timeout: 15000 });
      if (stdout.trim() === BUDGET_EXCEEDED)
        return {
          ok: false,
          source: 'ax',
          app,
          error: 'Accessibility collection budget exceeded',
          errorCode: 'AX_COLLECTION_LIMIT',
          durationMs: Date.now() - startedAt,
          coverageIncomplete: true,
        };
      const tree = parseAxLines(stdout);
      if (!tree) {
        return {
          ok: false,
          source: 'ax',
          app,
          error: 'No accessible window returned. Check the target app and observed permissions.',
          errorCode: 'AX_NO_WINDOW',
          durationMs: Date.now() - startedAt,
          ...(stdout.startsWith(ENCODED_HEADER) ? { coverageIncomplete: true } : {}),
        };
      }
      return { ok: true, source: 'ax', app, tree };
    } catch (error: unknown) {
      const failure = error as { code?: string; killed?: boolean } | null;
      return {
        ok: false,
        source: 'ax',
        app,
        error: failure?.killed
          ? 'Accessibility collection timed out. Retry with a smaller depth or inspect desktop permission status.'
          : 'Accessibility process failed. Check the target app and observed desktop permissions.',
        errorCode: failure?.killed ? 'AX_TIMEOUT' : 'AX_PROCESS_FAILED',
        durationMs: Date.now() - startedAt,
        ...(failure?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || failure?.killed ? { coverageIncomplete: true } : {}),
      };
    }
  }

  private buildScript(appTarget: string, maxDepth: number): string {
    // Emits depth-prefixed, FS-delimited lines (see FS/RS docs above). Wrapped in
    // System Events so accessibility vocabulary resolves.
    return `use scripting additions
property axVisited : 0
property axCharacters : 0
property axLimit : false
on encodeField(rawText)
  set savedDelimiters to AppleScript's text item delimiters
  set encodedText to rawText as text
  repeat with pair in {{"%", "%25"}, {ASCII character 31, "%1F"}, {return, "%0D"}, {linefeed, "%0A"}}
    set AppleScript's text item delimiters to item 1 of pair
    set pieces to text items of encodedText
    set AppleScript's text item delimiters to item 2 of pair
    set encodedText to pieces as text
  end repeat
  set AppleScript's text item delimiters to savedDelimiters
  return encodedText
end encodeField
on emit(elem, depth, maxD)
  if my axLimit then return ""
  if my axVisited >= 2000 then
    set my axLimit to true
    return ""
  end if
  set my axVisited to (my axVisited) + 1
  tell application "System Events"
    set axOutputText to ""
    set r to ""
    set n to ""
    set v to ""
    set px to ""
    set py to ""
    set sw to ""
    set sh to ""
    try
      set r to role of elem as text
      if subrole of elem is "AXSecureTextField" then set r to "AXSecureTextField"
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
      if vv is not missing value and r is not "AXSecureTextField" then set v to vv as text
    end try
    try
      set {a, b} to position of elem
      set px to a as text
      set py to b as text
      set {c, d2} to size of elem
      set sw to c as text
      set sh to d2 as text
    end try
    set my axCharacters to (my axCharacters) + (count n) + (count v) + (count r) + 100
    if my axCharacters > 250000 then
      set my axLimit to true
      return ""
    end if
    set axOutputText to (depth as text) & "${FS}" & my encodeField(r) & "${FS}" & my encodeField(n) & "${FS}" & my encodeField(v) & "${FS}" & px & "${FS}" & py & "${FS}" & sw & "${FS}" & sh & "${RS}"
    if depth < maxD then
      try
        set kids to UI elements of elem
        repeat with k in kids
          if my axLimit then exit repeat
          set axOutputText to axOutputText & my emit(k, depth + 1, maxD)
        end repeat
      end try
    end if
    return axOutputText
  end tell
end emit

tell application "System Events"
  set targetProc to ${appTarget}
  set frontWin to missing value
  try
    set frontWin to window 1 of targetProc
  end try
  if frontWin is missing value then return ""
  set treeText to my emit(frontWin, 0, ${maxDepth})
  if my axLimit then return "${BUDGET_EXCEEDED}"
  return "${ENCODED_HEADER}" & linefeed & treeText
end tell`;
  }
}

/**
 * Parse the depth-prefixed FS-delimited lines produced by the AppleScript
 * emitter into a nested `AxNode` tree. Exported for unit testing without a Mac.
 */
export function parseAxLines(stdout: string): AxNode | null {
  const encoded = stdout.startsWith(`${ENCODED_HEADER}\n`) || stdout.startsWith(`${ENCODED_HEADER}\r\n`);
  const body = encoded ? stdout.slice(stdout.indexOf('\n') + 1) : stdout;
  const decode = (value: string) =>
    encoded ? value.replace(/%(25|1F|0D|0A)/g, (_, code: string) => ({ '25': '%', '1F': FS, '0D': '\r', '0A': '\n' })[code]!) : value;
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;

  type Parsed = { depth: number; node: AxNode };
  const parsed: Parsed[] = [];

  for (const line of lines) {
    const cols = line.split(FS);
    if (encoded && cols.length !== 8) return null;
    if (cols.length < 8) continue;
    const [depthStr, roleRaw, name, value, xStr, yStr, wStr, hStr] = cols;
    const depth = Number.parseInt(depthStr, 10);
    if (
      encoded &&
      (!/^(0|[1-9][0-9]*)$/.test(depthStr) ||
        depth > 32 ||
        !roleRaw ||
        (!parsed.length ? depth !== 0 : depth === 0 || depth > parsed[parsed.length - 1]!.depth + 1) ||
        [roleRaw, name, value].some((field) => /%(?!25|1F|0D|0A)/.test(field)))
    )
      return null;
    if (Number.isNaN(depth)) continue;

    const role = normalizeRole(decode(roleRaw));
    const node: AxNode = { role, actionable: isActionableRole(role) };
    if (name) node.name = decode(name);
    if (value) node.value = decode(value);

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
