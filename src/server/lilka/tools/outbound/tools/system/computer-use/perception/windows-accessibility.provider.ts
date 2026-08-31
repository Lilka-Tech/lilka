import type { AccessibilityTreeResult } from '../types';
import type { AccessibilityProvider } from './accessibility.provider';
import { parseAxLines } from './mac-accessibility.provider';

type ExecFileAsync = (file: string, args: string[], options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;

/**
 * Windows accessibility provider backed by UI Automation (System.Windows.Automation)
 * driven through PowerShell. It emits the same depth-prefixed, FS-delimited line
 * format as the macOS provider so both share `parseAxLines` and produce identical
 * `AxNode` trees. The raw UIA ControlType (e.g. "ControlType.Button") is
 * normalized by the shared role normalizer.
 */
const FS = '\u001f';

export class WindowsAccessibilityProvider implements AccessibilityProvider {
  constructor(private readonly execFileAsync: ExecFileAsync) {}

  async getTree(appName: string | undefined, maxDepth: number): Promise<AccessibilityTreeResult> {
    const app = appName ?? 'frontmost';
    const script = buildPowerShellScript(appName, maxDepth);

    try {
      const { stdout } = await this.execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 15000 });
      const tree = parseAxLines(stdout);
      if (!tree) {
        return { ok: false, source: 'ax', app, error: 'No UI Automation element found for the target window' };
      }
      return { ok: true, source: 'ax', app, tree };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to read UI Automation tree';
      return { ok: false, source: 'ax', app, error: message };
    }
  }
}

/**
 * Build a PowerShell script that walks the UI Automation tree of the target
 * window (the app's main window when `appName` is given, otherwise the
 * foreground window) and prints FS-delimited, depth-prefixed lines.
 * Exported for unit testing the command construction without Windows.
 */
export function buildPowerShellScript(appName: string | undefined, maxDepth: number): string {
  const targetSelector = appName
    ? `Get-Process -Name '${appName.replace(/'/g, "''")}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 | ForEach-Object { $_.MainWindowHandle }`
    : `Add-Type -Namespace Win32 -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'; [Win32.U]::GetForegroundWindow()`;

  return [
    'Add-Type -AssemblyName UIAutomationClient',
    'Add-Type -AssemblyName UIAutomationTypes',
    `$fs = [char]0x1f`,
    `$hwnd = ${targetSelector}`,
    'if (-not $hwnd -or $hwnd -eq 0) { exit 0 }',
    '$root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)',
    'if (-not $root) { exit 0 }',
    `$maxD = ${maxDepth}`,
    'function Emit($e, $depth) {',
    '  try {',
    '    $r = $e.Current.ControlType.ProgrammaticName',
    '    $n = $e.Current.Name',
    '    $v = ""',
    '    $rect = $e.Current.BoundingRectangle',
    '    $x = [int]$rect.X; $y = [int]$rect.Y; $w = [int]$rect.Width; $h = [int]$rect.Height',
    '    Write-Output ("$depth$fs$r$fs$n$fs$v$fs$x$fs$y$fs$w$fs$h")',
    '  } catch {}',
    '  if ($depth -lt $maxD) {',
    '    try {',
    '      $children = $e.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)',
    '      foreach ($c in $children) { Emit $c ($depth + 1) }',
    '    } catch {}',
    '  }',
    '}',
    'Emit $root 0',
  ].join('\n');
}

// Re-export so callers importing from this module get a consistent FS reference.
export { FS };
