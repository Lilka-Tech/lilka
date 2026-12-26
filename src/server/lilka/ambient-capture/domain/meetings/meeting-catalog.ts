/**
 * Known macOS call applications, browser call domains, stability rules, and
 * untrusted external label sanitization (prompt-injection defense).
 * Adapted from anomalyco/hex `src/meeting/detection/catalog.rs` and `src/meeting/speakers.rs`
 * (MIT License, Copyright (c) 2026 Christopher Langton).
 */

export interface CallServiceMatch {
  providerKey: string;
  label: string;
  sourceKind: 'desktop_app' | 'browser_call';
  requiresLongStability: boolean;
  siteHost?: string;
}

const DESKTOP_CALL_APPS: Record<string, { label: string; longStability: boolean }> = {
  'us.zoom.xos': { label: 'Zoom', longStability: false },
  'com.microsoft.teams2': { label: 'Microsoft Teams', longStability: false },
  'com.microsoft.teams': { label: 'Microsoft Teams', longStability: false },
  'com.tinyspeck.slackmacgap': { label: 'Slack Huddle', longStability: true },
  'com.apple.FaceTime': { label: 'FaceTime', longStability: false },
  'net.whatsapp.WhatsApp': { label: 'WhatsApp', longStability: true },
  'com.gather.GatherV2': { label: 'Gather', longStability: true },
  'com.hnc.Discord': { label: 'Discord', longStability: false },
  'org.whispersystems.signal-desktop': { label: 'Signal', longStability: true },
  'ru.keepcoder.Telegram': { label: 'Telegram', longStability: true },
  'com.webex.meetingmanager': { label: 'Webex', longStability: false },
  'im.riot.app': { label: 'Element', longStability: true },
  'app.tuple.app': { label: 'Tuple', longStability: false },
  'com.ringcentral.glip': { label: 'RingCentral', longStability: false },
  'com.electron.dialpad': { label: 'Dialpad', longStability: false },
  'com.logmein.goto': { label: 'GoTo Meeting', longStability: false },
  'com.tencent.meeting': { label: 'Tencent Meeting', longStability: false },
  'com.larksuite.larkApp': { label: 'Lark', longStability: true },
  'io.aircall.workspace': { label: 'Aircall', longStability: false },
  'Mattermost.Desktop': { label: 'Mattermost', longStability: true },
  'inc.wonder.roam': { label: 'Roam', longStability: true },
};

const BROWSER_BUNDLE_IDS = new Set([
  'com.google.Chrome',
  'com.google.Chrome.canary',
  'com.apple.Safari',
  'company.thebrowser.Browser',
  'company.thebrowser.dia',
  'com.brave.Browser',
  'com.microsoft.edgemac',
  'org.mozilla.firefox',
  'com.operasoftware.Opera',
  'com.vivaldi.Vivaldi',
]);

const WEB_CALL_HOSTS: Array<{ match: (host: string, pathname: string) => boolean; providerKey: string; label: string; longStability: boolean }> = [
  {
    match: (h, p) => h === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\b/i.test(p),
    providerKey: 'meet.google.com',
    label: 'Google Meet',
    longStability: false,
  },
  {
    match: (h) => h === 'meet.google.com',
    providerKey: 'meet.google.com',
    label: 'Google Meet',
    longStability: false,
  },
  {
    match: (h) => h === 'teams.microsoft.com' || h === 'teams.cloud.microsoft' || h === 'teams.live.com',
    providerKey: 'com.microsoft.teams2',
    label: 'Microsoft Teams',
    longStability: false,
  },
  {
    match: (h) => h === 'zoom.us' || h.endsWith('.zoom.us'),
    providerKey: 'us.zoom.xos',
    label: 'Zoom',
    longStability: false,
  },
  {
    match: (h) => h === 'app.slack.com',
    providerKey: 'com.tinyspeck.slackmacgap',
    label: 'Slack Huddle',
    longStability: false,
  },
  {
    match: (h) => h === 'discord.com' || h === 'ptb.discord.com' || h === 'canary.discord.com',
    providerKey: 'com.hnc.Discord',
    label: 'Discord',
    longStability: false,
  },
  {
    match: (h) => h === 'web.whatsapp.com',
    providerKey: 'net.whatsapp.WhatsApp',
    label: 'WhatsApp',
    longStability: true,
  },
  {
    match: (h) => h === 'whereby.com' || h.endsWith('.whereby.com'),
    providerKey: 'whereby.com',
    label: 'Whereby',
    longStability: false,
  },
  {
    match: (h) => h === 'meet.jit.si' || h.endsWith('.jit.si'),
    providerKey: 'meet.jit.si',
    label: 'Jitsi Meet',
    longStability: false,
  },
  {
    match: (h) => h === 'app.gather.town' || h === 'app.v2.gather.town',
    providerKey: 'com.gather.GatherV2',
    label: 'Gather',
    longStability: true,
  },
  {
    match: (h) => h.endsWith('.webex.com') || h === 'webex.com',
    providerKey: 'com.webex.meetingmanager',
    label: 'Webex',
    longStability: false,
  },
  {
    match: (h) => h === 'call.element.io',
    providerKey: 'im.riot.app',
    label: 'Element Call',
    longStability: false,
  },
  {
    match: (h) => h.endsWith('.daily.co') || h === 'daily.co',
    providerKey: 'daily.co',
    label: 'Daily',
    longStability: false,
  },
  {
    match: (h) => h === 'meet.livekit.io',
    providerKey: 'meet.livekit.io',
    label: 'LiveKit Meet',
    longStability: false,
  },
  {
    match: (h) => h === 'app.cal.com' || h === 'cal.com',
    providerKey: 'cal.com',
    label: 'Cal.com Video',
    longStability: false,
  },
];

export function isKnownBrowserBundle(bundleId: string): boolean {
  return BROWSER_BUNDLE_IDS.has(bundleId);
}

export function matchCallService(input: { bundleId: string; browserUrl?: string | null; windowTitle?: string | null }): CallServiceMatch | null {
  const desktop = DESKTOP_CALL_APPS[input.bundleId];
  if (desktop) {
    return {
      providerKey: input.bundleId,
      label: desktop.label,
      sourceKind: 'desktop_app',
      requiresLongStability: desktop.longStability,
    };
  }

  if (isKnownBrowserBundle(input.bundleId)) {
    if (input.browserUrl) {
      try {
        const parsed = new URL(input.browserUrl);
        const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
        const matched = WEB_CALL_HOSTS.find((rule) => rule.match(host, parsed.pathname));
        if (matched) {
          return {
            providerKey: matched.providerKey,
            label: matched.label,
            sourceKind: 'browser_call',
            requiresLongStability: matched.longStability,
            siteHost: host,
          };
        }
        // Known non-call website URL in active browser tab: do not treat as a call.
        return null;
      } catch {
        // Invalid URL falls through to window-title / generic browser check.
      }
    }
    const title = (input.windowTitle ?? '').toLowerCase();
    if (/\b(google meet|microsoft teams|zoom meeting|huddle|whereby|jitsi)\b/i.test(title)) {
      return {
        providerKey: 'browser_call',
        label: 'Browser Call',
        sourceKind: 'browser_call',
        requiresLongStability: false,
      };
    }
    return {
      providerKey: 'browser_call',
      label: 'Browser Call',
      sourceKind: 'browser_call',
      requiresLongStability: true,
    };
  }

  return null;
}

const RESERVED_SPEAKER_LABELS = new Set(['você', 'voce', 'you', 'outros', 'them', 'speaker', 'notes']);

/**
 * Prompt-injection defense for untrusted remote titles/speaker names/URLs embedded in Markdown or LLM prompts.
 */
export function sanitizeExternalLabel(raw: string | null | undefined, fallback = 'Externo', maxLength = 64): string {
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/[*`[\]<>\\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength);
  if (!cleaned) return fallback;
  if (RESERVED_SPEAKER_LABELS.has(cleaned.toLowerCase()) || /^speaker\s+\d+$/i.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}
