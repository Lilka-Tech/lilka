/**
 * Known macOS call applications, browser call domains, stability rules, helper
 * bundle normalization, and untrusted external label sanitization.
 * Adapted from anomalyco/hex `src/meeting/detection/catalog.rs` and `src/meeting/speakers.rs`
 * (MIT License, Copyright (c) 2026 Christopher Langton).
 */

export type MeetingProviderChannel = 'desktop' | 'browser' | 'both';

export interface MeetingCatalogProvider {
  readonly providerKey: string;
  readonly label: string;
  readonly channel: MeetingProviderChannel;
  readonly domains?: readonly string[];
  readonly bundleIds?: readonly string[];
}

export interface CallServiceMatch {
  providerKey: string;
  label: string;
  sourceKind: 'desktop_app' | 'browser_call';
  requiresLongStability: boolean;
  siteHost?: string;
}

const DESKTOP_CALL_APPS: Record<string, { providerKey: string; label: string; longStability: boolean }> = {
  'us.zoom.xos': { providerKey: 'us.zoom.xos', label: 'Zoom', longStability: false },
  'com.microsoft.teams2': { providerKey: 'com.microsoft.teams2', label: 'Microsoft Teams', longStability: false },
  'com.microsoft.teams': { providerKey: 'com.microsoft.teams2', label: 'Microsoft Teams', longStability: false },
  'com.tinyspeck.slackmacgap': { providerKey: 'com.tinyspeck.slackmacgap', label: 'Slack Huddle', longStability: true },
  'com.apple.FaceTime': { providerKey: 'com.apple.FaceTime', label: 'FaceTime', longStability: false },
  'net.whatsapp.WhatsApp': { providerKey: 'net.whatsapp.WhatsApp', label: 'WhatsApp', longStability: true },
  'com.gather.GatherV2': { providerKey: 'com.gather.GatherV2', label: 'Gather', longStability: true },
  'com.hnc.Discord': { providerKey: 'com.hnc.Discord', label: 'Discord', longStability: false },
  'org.whispersystems.signal-desktop': { providerKey: 'org.whispersystems.signal-desktop', label: 'Signal', longStability: true },
  'ru.keepcoder.Telegram': { providerKey: 'ru.keepcoder.Telegram', label: 'Telegram', longStability: true },
  'com.webex.meetingmanager': { providerKey: 'com.webex.meetingmanager', label: 'Webex', longStability: false },
  'im.riot.app': { providerKey: 'im.riot.app', label: 'Element', longStability: true },
  'app.tuple.app': { providerKey: 'app.tuple.app', label: 'Tuple', longStability: false },
  'com.ringcentral.glip': { providerKey: 'com.ringcentral.glip', label: 'RingCentral', longStability: false },
  'com.electron.dialpad': { providerKey: 'com.electron.dialpad', label: 'Dialpad', longStability: false },
  'com.logmein.goto': { providerKey: 'com.logmein.goto', label: 'GoTo Meeting', longStability: false },
  'com.tencent.meeting': { providerKey: 'com.tencent.meeting', label: 'Tencent Meeting', longStability: false },
  'com.larksuite.larkApp': { providerKey: 'com.larksuite.larkApp', label: 'Lark', longStability: true },
  'io.aircall.workspace': { providerKey: 'io.aircall.workspace', label: 'Aircall', longStability: false },
  'Mattermost.Desktop': { providerKey: 'Mattermost.Desktop', label: 'Mattermost', longStability: true },
  'inc.wonder.roam': { providerKey: 'inc.wonder.roam', label: 'Roam', longStability: true },
  'com.amazon.Amazon-Chime': { providerKey: 'com.amazon.Amazon-Chime', label: 'Amazon Chime', longStability: false },
};

const BROWSER_BUNDLE_IDS = [
  'com.google.Chrome',
  'com.google.Chrome.canary',
  'org.chromium.Chromium',
  'com.apple.Safari',
  'company.thebrowser.Browser',
  'company.thebrowser.dia',
  'com.brave.Browser',
  'com.microsoft.edgemac',
  'org.mozilla.firefox',
  'com.operasoftware.Opera',
  'com.vivaldi.Vivaldi',
] as const;

const BROWSER_BUNDLE_SET = new Set<string>(BROWSER_BUNDLE_IDS);

const KNOWN_CANONICAL_BUNDLES: readonly string[] = [...Object.keys(DESKTOP_CALL_APPS), ...BROWSER_BUNDLE_IDS];
const CANONICAL_BY_LOWER = new Map<string, string>(KNOWN_CANONICAL_BUNDLES.map((id) => [id.toLowerCase(), id]));
const CANONICAL_PREFIXES_LOWER = KNOWN_CANONICAL_BUNDLES.map((id) => ({
  id,
  prefix: `${id.toLowerCase()}.`,
})).sort((a, b) => b.prefix.length - a.prefix.length);

export const KNOWN_MEETING_WEB_HOSTS: readonly string[] = [
  'meet.google.com',
  'teams.microsoft.com',
  'teams.cloud.microsoft',
  'teams.live.com',
  'zoom.us',
  'app.slack.com',
  'discord.com',
  'ptb.discord.com',
  'canary.discord.com',
  'web.whatsapp.com',
  'whereby.com',
  'meet.jit.si',
  'jit.si',
  'app.gather.town',
  'app.v2.gather.town',
  'webex.com',
  'call.element.io',
  'daily.co',
  'meet.livekit.io',
  'app.cal.com',
  'cal.com',
  'app.chime.aws',
  'chime.aws',
];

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
  {
    match: (h) => h === 'app.chime.aws' || h === 'chime.aws' || h.endsWith('.chime.aws'),
    providerKey: 'com.amazon.Amazon-Chime',
    label: 'Amazon Chime',
    longStability: false,
  },
];

export const MEETING_CATALOG_PROVIDERS: readonly MeetingCatalogProvider[] = [
  { providerKey: 'meet.google.com', label: 'Google Meet', channel: 'browser', domains: ['meet.google.com'] },
  { providerKey: 'us.zoom.xos', label: 'Zoom', channel: 'both', domains: ['zoom.us'], bundleIds: ['us.zoom.xos'] },
  {
    providerKey: 'com.microsoft.teams2',
    label: 'Microsoft Teams',
    channel: 'both',
    domains: ['teams.microsoft.com'],
    bundleIds: ['com.microsoft.teams2', 'com.microsoft.teams'],
  },
  {
    providerKey: 'com.tinyspeck.slackmacgap',
    label: 'Slack Huddle',
    channel: 'both',
    domains: ['app.slack.com'],
    bundleIds: ['com.tinyspeck.slackmacgap'],
  },
  { providerKey: 'com.hnc.Discord', label: 'Discord', channel: 'both', domains: ['discord.com'], bundleIds: ['com.hnc.Discord'] },
  { providerKey: 'com.apple.FaceTime', label: 'FaceTime', channel: 'desktop', bundleIds: ['com.apple.FaceTime'] },
  {
    providerKey: 'net.whatsapp.WhatsApp',
    label: 'WhatsApp',
    channel: 'both',
    domains: ['web.whatsapp.com'],
    bundleIds: ['net.whatsapp.WhatsApp'],
  },
  {
    providerKey: 'com.webex.meetingmanager',
    label: 'Webex',
    channel: 'both',
    domains: ['webex.com'],
    bundleIds: ['com.webex.meetingmanager'],
  },
  { providerKey: 'whereby.com', label: 'Whereby', channel: 'browser', domains: ['whereby.com'] },
  { providerKey: 'meet.jit.si', label: 'Jitsi Meet', channel: 'browser', domains: ['meet.jit.si'] },
  { providerKey: 'com.gather.GatherV2', label: 'Gather', channel: 'both', domains: ['gather.town'], bundleIds: ['com.gather.GatherV2'] },
  { providerKey: 'browser_call', label: 'Other browser calls', channel: 'browser' },
];

export function resolveCanonicalBundleId(bundleId: string, appName?: string | null): string {
  const trimmed = bundleId.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  const exact = CANONICAL_BY_LOWER.get(lower);
  if (exact) return exact;

  if (lower === 'company.thebrowser.browser.helper' || lower.startsWith('company.thebrowser.browser.helper.')) {
    return /\bdia\b/i.test(appName ?? '') ? 'company.thebrowser.dia' : 'company.thebrowser.Browser';
  }
  if (lower.startsWith('com.apple.webkit.')) {
    return 'com.apple.Safari';
  }

  for (const candidate of CANONICAL_PREFIXES_LOWER) {
    if (lower.startsWith(candidate.prefix)) {
      return candidate.id;
    }
  }

  return trimmed;
}

export function resolveBrowserAppBundleId(bundleId: string, appName?: string | null): string | null {
  const canonical = resolveCanonicalBundleId(bundleId, appName);
  return BROWSER_BUNDLE_SET.has(canonical) ? canonical : null;
}

export function isKnownBrowserBundle(bundleId: string, appName?: string | null): boolean {
  return resolveBrowserAppBundleId(bundleId, appName) !== null;
}

export function matchCallService(input: {
  bundleId: string;
  appName?: string | null;
  browserUrl?: string | null;
  windowTitle?: string | null;
}): CallServiceMatch | null {
  const canonicalBundle = resolveCanonicalBundleId(input.bundleId, input.appName);
  const desktop = DESKTOP_CALL_APPS[canonicalBundle];
  if (desktop) {
    return {
      providerKey: desktop.providerKey,
      label: desktop.label,
      sourceKind: 'desktop_app',
      requiresLongStability: desktop.longStability,
    };
  }

  if (isKnownBrowserBundle(canonicalBundle, input.appName)) {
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
    if (/\b(google meet|microsoft teams|zoom meeting|zoom|huddle|whereby|jitsi|webex|discord|chime)\b/i.test(title)) {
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
