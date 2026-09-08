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
    if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 32)
      return { ok: false, source: 'ax', app, error: 'Invalid accessibility depth', coverageIncomplete: true };
    const script = buildPowerShellScript(appName, maxDepth);

    try {
      const { stdout } = await this.execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 15000 });
      if (stdout.trim() === 'LILKA_AX_BUDGET_EXCEEDED')
        return { ok: false, source: 'ax', app, error: 'Accessibility collection incomplete', coverageIncomplete: true };
      const tree = parseAxLines(stdout);
      if (!tree) {
        return {
          ok: false,
          source: 'ax',
          app,
          error: 'No UI Automation element found for the target window',
          ...(stdout.startsWith('LILKA_AX_V2') ? { coverageIncomplete: true } : {}),
        };
      }
      return { ok: true, source: 'ax', app, tree };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to read UI Automation tree';
      const failure = error as { code?: string; killed?: boolean } | null;
      return {
        ok: false,
        source: 'ax',
        app,
        error: message,
        ...(failure?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || failure?.killed ? { coverageIncomplete: true } : {}),
      };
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
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 32) throw new Error('Invalid accessibility depth');
  const targetSelector = appName
    ? `Get-Process -Name '${appName.replace(/'/g, "''")}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 | ForEach-Object { $_.MainWindowHandle }`
    : `Add-Type -Namespace Win32 -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'; [Win32.U]::GetForegroundWindow()`;

  return [
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
    'Add-Type -AssemblyName UIAutomationClient',
    'Add-Type -AssemblyName UIAutomationTypes',
    `$fs = [char]0x1f`,
    `$hwnd = & { ${targetSelector} }`,
    'if (-not $hwnd -or $hwnd -eq 0) { exit 0 }',
    '$root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)',
    'if (-not $root) { exit 0 }',
    'function Encode-Field([string]$value) { return $value.Replace("%", "%25").Replace([string][char]31, "%1F").Replace("`r", "%0D").Replace("`n", "%0A") }',
    `$maxD = ${maxDepth}`,
    '$script:axVisited = 0; $script:axCharacters = 0; $script:axIncomplete = $false',
    '$script:axOutput = [System.Text.StringBuilder]::new()',
    'function Emit($e, $depth) {',
    '  if ($script:axIncomplete) { return }',
    '  if ($script:axVisited -ge 2000) { $script:axIncomplete = $true; return }',
    '  $script:axVisited++',
    '  try {',
    '    $r = $e.Current.ControlType.ProgrammaticName',
    '    if ($e.Current.IsPassword) { $r = "SecureTextField" }',
    '    $n = $e.Current.Name',
    '    $v = ""',
    '    $script:axCharacters += ([string]$r).Length + ([string]$n).Length + ([string]$v).Length + 100',
    '    if ($script:axCharacters -gt 250000) { $script:axIncomplete = $true; return }',
    '    $rect = $e.Current.BoundingRectangle',
    '    $x = [int]$rect.X; $y = [int]$rect.Y; $w = [int]$rect.Width; $h = [int]$rect.Height',
    '    $r = Encode-Field $r; $n = Encode-Field $n; $v = Encode-Field $v',
    '    [void]$script:axOutput.AppendLine("$depth$fs$r$fs$n$fs$v$fs$x$fs$y$fs$w$fs$h")',
    '  } catch { $script:axIncomplete = $true; return }',
    '  if ($depth -lt $maxD) {',
    '    try {',
    '      $children = $e.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)',
    '      foreach ($c in $children) { if ($script:axIncomplete) { break }; Emit $c ($depth + 1) }',
    '    } catch { $script:axIncomplete = $true; return }',
    '  }',
    '}',
    'Emit $root 0',
    'if ($script:axIncomplete) { Write-Output "LILKA_AX_BUDGET_EXCEEDED" } else { Write-Output "LILKA_AX_V2"; Write-Output $script:axOutput.ToString() }',
  ].join('\n');
}

// Re-export so callers importing from this module get a consistent FS reference.
export { FS };
