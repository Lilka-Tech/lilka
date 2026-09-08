import type { AccessibilityTreeResult } from '../types';
import type { AccessibilityProvider } from './accessibility.provider';
import { parseAxLines } from './mac-accessibility.provider';

type ExecFileAsync = (file: string, args: string[], options: { timeout: number; maxBuffer: number }) => Promise<{ stdout: string; stderr: string }>;
type WindowBinding = { pid: number; title: string };

/** Read-only AT-SPI collector. Integration requires binding the selected desktop
 * surface to this active window; merely having Python is not capture readiness. */
export class LinuxAccessibilityProvider implements AccessibilityProvider {
  constructor(private readonly execFileAsync: ExecFileAsync) {}
  async getTree(appName: string | undefined, maxDepth: number, expected?: WindowBinding): Promise<AccessibilityTreeResult> {
    const app = appName ?? 'frontmost';
    if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 32)
      return { ok: false, source: 'ax', app, error: 'Invalid accessibility depth', coverageIncomplete: true };
    try {
      const { stdout } = await this.execFileAsync('/usr/bin/python3', ['-c', buildLinuxAccessibilityScript(appName, maxDepth, expected)], {
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
      });
      if (stdout.trim() === 'LILKA_AX_UNAVAILABLE')
        return { ok: false, source: 'ax', app, error: 'AT-SPI active window unavailable', ...(expected ? { coverageIncomplete: true } : {}) };
      const tree = parseAxLines(stdout);
      if (!tree) return { ok: false, source: 'ax', app, error: 'AT-SPI collection incomplete', coverageIncomplete: true };
      return { ok: true, source: 'ax', app, tree };
    } catch {
      return { ok: false, source: 'ax', app, error: 'AT-SPI collection failed', coverageIncomplete: true };
    }
  }
}

export function buildLinuxAccessibilityScript(appName: string | undefined, maxDepth: number, expected?: WindowBinding): string {
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 32) throw new Error('Invalid accessibility depth');
  if (expected && (!Number.isSafeInteger(expected.pid) || expected.pid <= 0 || typeof expected.title !== 'string' || expected.title.length > 4096))
    throw new Error('Invalid accessibility window binding');
  return `import sys, json
try:
 import gi
 gi.require_version('Atspi', '2.0')
 from gi.repository import Atspi
except ImportError:
 print('LILKA_AX_UNAVAILABLE'); sys.exit(0)
except ValueError:
 print('LILKA_AX_UNAVAILABLE'); sys.exit(0)
target = json.loads(${JSON.stringify(JSON.stringify(appName ?? null))})
expected = json.loads(${JSON.stringify(JSON.stringify(expected ?? null))})
max_depth = ${maxDepth}
visited = 0
characters = 0
lines = ['LILKA_AX_V2']
def children(node):
 count = node.get_child_count()
 if count < 0 or count > 2000: raise RuntimeError('budget')
 return range(count)
def field(value):
 return str(value or '').replace('%','%25').replace(chr(31),'%1F').replace('\\r','%0D').replace('\\n','%0A')
def emit(node, depth):
 global visited, characters
 visited += 1
 if visited > 2000: raise RuntimeError('budget')
 secure = node.get_role() == Atspi.Role.PASSWORD_TEXT
 role = 'SecureTextField' if secure else ('AXWindow' if depth == 0 else node.get_role_name())
 name = '' if secure else node.get_name()
 value = ''
 if not secure:
  text = node.get_text_iface()
  if text:
   count = Atspi.Text.get_character_count(text)
   if count < 0 or count > 250000 - characters: raise RuntimeError('budget')
   value = Atspi.Text.get_text(text, 0, count)
 characters += len(role or '') + len(name or '') + len(value) + 100
 if characters > 250000: raise RuntimeError('budget')
 component = node.get_component_iface()
 rect = component.get_extents(Atspi.CoordType.SCREEN) if component else None
 coords = [rect.x,rect.y,rect.width,rect.height] if rect else [0,0,0,0]
 lines.append(chr(31).join([str(depth),field(role),field(name),field(value)] + [str(v) for v in coords]))
 indices = children(node)
 if depth >= max_depth and len(indices): raise RuntimeError('budget')
 for index in indices: emit(node.get_child_at_index(index), depth+1)
try:
 desktop = Atspi.get_desktop(0)
 candidates = []
 inspected = 0
 for app_index in children(desktop):
  application = desktop.get_child_at_index(app_index)
  if expected is not None and application.get_process_id() != expected['pid']: continue
  if target is not None and application.get_name() != target: continue
  for window_index in children(application):
   inspected += 1
   if inspected > 2000: raise RuntimeError('budget')
   window = application.get_child_at_index(window_index)
   if window.get_state_set().contains(Atspi.StateType.ACTIVE) and (expected is None or window.get_name() == expected['title']): candidates.append(window)
 if len(candidates) != 1:
  print('LILKA_AX_UNAVAILABLE'); sys.exit(0)
 root = candidates[0]
 emit(root, 0)
 root.clear_cache()
 if expected is not None and (root.get_process_id() != expected['pid'] or root.get_name() != expected['title']): raise RuntimeError('changed')
 if not root.get_state_set().contains(Atspi.StateType.ACTIVE): raise RuntimeError('changed')
 print('\\n'.join(lines))
except Exception:
 print('LILKA_AX_BUDGET_EXCEEDED')
`;
}
