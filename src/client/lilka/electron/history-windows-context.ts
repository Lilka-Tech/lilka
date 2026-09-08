import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export async function historyWindowsContext(
  surfaceId: string,
  run: typeof execute = execute,
): Promise<{ appId: string; pid: number; windowId: number } | null> {
  const match = /^window:(\d+):\d+$/.exec(surfaceId);
  const windowId = match ? Number(match[1]) : NaN;
  if (!Number.isSafeInteger(windowId) || windowId <= 0) return null;
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script(windowId)], {
      timeout: 5000,
      maxBuffer: 8192,
      windowsHide: true,
    });
    const value = JSON.parse(String(stdout));
    if (
      !value ||
      value.windowId !== windowId ||
      !Number.isSafeInteger(value.pid) ||
      value.pid <= 0 ||
      typeof value.appId !== 'string' ||
      !/^[a-z]:\\/i.test(value.appId) ||
      value.appId.length > 512
    )
      return null;
    return { appId: value.appId.toLowerCase(), pid: value.pid, windowId };
  } catch {
    return null;
  }
}

function script(windowId: number): string {
  return `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -Namespace LilkaHistory -Name WindowIdentity -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint processId);
'@
$selectedHandle = [IntPtr]::new(${windowId})
if ([LilkaHistory.WindowIdentity]::GetForegroundWindow() -ne $selectedHandle) { 'null'; exit }
[uint32]$ownerProcessId = 0
$threadId = [LilkaHistory.WindowIdentity]::GetWindowThreadProcessId($selectedHandle, [ref]$ownerProcessId)
if ($threadId -eq 0 -or $ownerProcessId -eq 0) { 'null'; exit }
$ownerProcess = Get-Process -Id $ownerProcessId -ErrorAction Stop
$executablePath = $ownerProcess.Path
if (-not $executablePath -or [LilkaHistory.WindowIdentity]::GetForegroundWindow() -ne $selectedHandle) { 'null'; exit }
@{ appId = $executablePath; pid = $ownerProcessId; windowId = $selectedHandle.ToInt64() } | ConvertTo-Json -Compress`;
}
