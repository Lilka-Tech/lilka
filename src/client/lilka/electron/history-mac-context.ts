import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export function isLilkaCaptureContext(context: { appId: string; pid: number }, desktopPid = process.pid): boolean {
  return context.pid === desktopPid || context.appId === 'com.lilka.app';
}

/** CGWindowListOptionOnScreenOnly returns windows in front-to-back order. */
export function isFrontmostOwnedWindow(windows: Array<{ kCGWindowNumber: number; kCGWindowOwnerPID: number }>, pid: number, windowId: number): boolean {
  for (const window of windows) {
    if (Number(window.kCGWindowOwnerPID) === pid) return Number(window.kCGWindowNumber) === windowId;
  }
  return false;
}
const script = `ObjC.import('AppKit'); ObjC.import('CoreGraphics');
function run(argv) {
  var app = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  var appId = ObjC.unwrap(app.bundleIdentifier);
  if (!appId || appId === 'com.apple.loginwindow') return 'null';
  var pid = Number(app.processIdentifier);
  var windows = ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(17, 0));
  var windowId = Number(argv[0]);
  var match = (${isFrontmostOwnedWindow.toString()})(windows, pid, windowId);
  return JSON.stringify(match ? { appId: appId, pid: pid, windowId: windowId } : null);
}`;

/** Electron window source IDs contain the native CGWindowID on macOS. */
export async function historyMacContext(surfaceId: string): Promise<{ appId: string; pid: number; windowId: number } | null> {
  const match = /^window:(\d+):\d+$/.exec(surfaceId);
  const nativeWindowId = match?.[1];
  if (!nativeWindowId) return null;
  const { stdout } = await execute('osascript', ['-l', 'JavaScript', '-e', script, nativeWindowId], { timeout: 5000 });
  const value = JSON.parse(stdout);
  if (!value) return null;
  if (typeof value.appId !== 'string' || !value.appId || !Number.isInteger(value.pid) || value.pid <= 0 || value.windowId !== Number(nativeWindowId))
    throw new Error('Invalid native capture identity');
  return value;
}
