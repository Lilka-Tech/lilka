import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { KNOWN_MEETING_WEB_HOSTS, resolveBrowserAppBundleId } from '@/shared/models/meeting-catalog';

const execute = promisify(execFile);

const SCRIPTABLE_BROWSERS = new Set([
  'com.google.Chrome',
  'com.google.Chrome.canary',
  'org.chromium.Chromium',
  'com.brave.Browser',
  'com.microsoft.edgemac',
  'company.thebrowser.Browser',
  'company.thebrowser.dia',
  'com.operasoftware.Opera',
  'com.vivaldi.Vivaldi',
  'com.apple.Safari',
]);

export interface MeetingBrowserProbeResult {
  browserUrl: string | null;
  windowTitle: string | null;
}

interface RawProbePayload {
  matched?: boolean;
  url?: string | null;
  title?: string | null;
  origin?: string | null;
}

function sanitizeHttpUrl(value: unknown, originOnly: boolean): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return originOnly ? parsed.origin : parsed.toString();
  } catch {
    return null;
  }
}

export function parseMeetingBrowserProbeOutput(rawStdout: string): MeetingBrowserProbeResult {
  const trimmed = rawStdout.trim();
  if (!trimmed || trimmed === 'null') return { browserUrl: null, windowTitle: null };
  try {
    const parsed = JSON.parse(trimmed) as RawProbePayload | null;
    if (!parsed || typeof parsed !== 'object') return { browserUrl: null, windowTitle: null };
    if (parsed.matched) {
      const browserUrl = sanitizeHttpUrl(parsed.url, false);
      const windowTitle = typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 200) : null;
      return { browserUrl, windowTitle };
    }
    return { browserUrl: sanitizeHttpUrl(parsed.origin, true), windowTitle: null };
  } catch {
    return { browserUrl: null, windowTitle: null };
  }
}

// Inspects open browser tabs without launching, activating, or injecting scripts into pages.
// Returns full URL + title ONLY when a tab host matches KNOWN_MEETING_WEB_HOSTS; otherwise
// returns just the active tab origin so non-call browsing does not trigger false positives.
const JXA_MEETING_BROWSER_SCRIPT = `ObjC.import('AppKit');
function hostMatches(rawUrl, hosts) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  var m = rawUrl.match(/^https?:\\/\\/([^\\/:?#]+)/i);
  if (!m) return false;
  var host = m[1].toLowerCase().replace(/^www\\./, '');
  for (var i = 0; i < hosts.length; i++) {
    var target = hosts[i];
    if (host === target || (host.length > target.length && host.slice(-(target.length + 1)) === '.' + target)) {
      return true;
    }
  }
  return false;
}
function originOf(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  var m = rawUrl.match(/^(https?:\\/\\/[^\\/?#]+)/i);
  return m ? m[1] : null;
}
function readTabInfo(tab, isSafari) {
  try {
    var url = tab.url();
    var title = '';
    try { title = isSafari ? tab.name() : tab.title(); } catch (e) {}
    return { url: url ? String(url) : '', title: title ? String(title) : '' };
  } catch (e) {
    return null;
  }
}
function run(argv) {
  var bundleId = argv[0];
  var hosts = JSON.parse(argv[1]);
  var running = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(bundleId);
  if (!running || Number(running.count) === 0) return 'null';
  var isSafari = bundleId === 'com.apple.Safari';
  var app = Application(bundleId);
  if (!app.running()) return 'null';
  var activeOrigin = null;
  var maxWindows = 8;
  var maxTabs = 40;
  var windows = [];
  try { windows = app.windows(); } catch (e) { return 'null'; }
  var winCount = Math.min(windows.length, maxWindows);
  if (winCount > 0) {
    try {
      var activeTab = isSafari ? windows[0].currentTab() : windows[0].activeTab();
      var activeInfo = readTabInfo(activeTab, isSafari);
      if (activeInfo) {
        if (hostMatches(activeInfo.url, hosts)) {
          return JSON.stringify({ matched: true, url: activeInfo.url, title: activeInfo.title });
        }
        activeOrigin = originOf(activeInfo.url);
      }
    } catch (e) {}
  }
  for (var w = 0; w < winCount; w++) {
    var tabs = [];
    try { tabs = windows[w].tabs(); } catch (e) { continue; }
    var tabCount = Math.min(tabs.length, maxTabs);
    for (var t = 0; t < tabCount; t++) {
      var info = readTabInfo(tabs[t], isSafari);
      if (info && hostMatches(info.url, hosts)) {
        return JSON.stringify({ matched: true, url: info.url, title: info.title });
      }
    }
  }
  if (activeOrigin) {
    return JSON.stringify({ matched: false, origin: activeOrigin });
  }
  return 'null';
}`;

export async function probeMeetingBrowserContext(
  input: { bundleId: string; appName?: string | null },
  run: typeof execute = execute,
): Promise<MeetingBrowserProbeResult> {
  const browserAppId = resolveBrowserAppBundleId(input.bundleId, input.appName);
  if (!browserAppId || !SCRIPTABLE_BROWSERS.has(browserAppId)) {
    return { browserUrl: null, windowTitle: null };
  }
  try {
    const { stdout } = await run('osascript', ['-l', 'JavaScript', '-e', JXA_MEETING_BROWSER_SCRIPT, browserAppId, JSON.stringify(KNOWN_MEETING_WEB_HOSTS)], {
      timeout: 2500,
      maxBuffer: 16384,
    });
    return parseMeetingBrowserProbeOutput(String(stdout));
  } catch {
    return { browserUrl: null, windowTitle: null };
  }
}
