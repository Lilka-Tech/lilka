import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { HISTORY_MAC_BROWSER_APP_IDS } from '@/server/shared/schemas/history-capture-capabilities';

const execute = promisify(execFile);
const supported = new Set<string>(HISTORY_MAC_BROWSER_APP_IDS);

/** Browser scripting metadata, never a URL inferred from page accessibility. */
export async function historyMacBrowserOrigin(context: { appId: string; pid: number }, run: typeof execute = execute): Promise<string | null> {
  if (!supported.has(context.appId) || !Number.isSafeInteger(context.pid) || context.pid <= 0) return null;
  try {
    const { stdout } = await run('osascript', ['-l', 'JavaScript', '-e', script, context.appId, String(context.pid)], { timeout: 5000, maxBuffer: 8192 });
    return browserOrigin(JSON.parse(String(stdout)));
  } catch {
    return null;
  }
}

export function browserOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

// Chromium/Dia expose active tab.URL; Safari exposes current tab.URL. These
// scripting properties do not execute JavaScript inside the page.
// Do not activate/launch an application or enumerate tabs.
const script = `ObjC.import('AppKit');
function run(argv) {
  function current() {
    var front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    return ObjC.unwrap(front.bundleIdentifier) === argv[0] && Number(front.processIdentifier) === Number(argv[1]);
  }
  if (!current()) return 'null';
  var app = Application(argv[0]);
  if (!app.running()) return 'null';
  var url = argv[0] === 'com.apple.Safari' ? app.windows[0].currentTab.url() : app.windows[0].activeTab.url();
  return JSON.stringify(current() ? url : null);
}`;
