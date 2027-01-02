export enum UsageSourceKind {
  LILKA = 'lilka',
  CLAUDE = 'claude',
  CURSOR = 'cursor',
  KIRO = 'kiro',
  ANTIGRAVITY = 'antigravity',
  CODEX = 'codex',
  OPENCODE = 'opencode',
  KILO = 'kilo',
  GEMINI_CLI = 'gemini-cli',
  ZED = 'zed',
  FREE_AUTO = 'free-auto',
}

export const EXTERNAL_USAGE_SOURCES: readonly UsageSourceKind[] = [
  UsageSourceKind.CLAUDE,
  UsageSourceKind.CURSOR,
  UsageSourceKind.KIRO,
  UsageSourceKind.ANTIGRAVITY,
  UsageSourceKind.CODEX,
  UsageSourceKind.OPENCODE,
  UsageSourceKind.KILO,
  UsageSourceKind.GEMINI_CLI,
  UsageSourceKind.ZED,
  UsageSourceKind.FREE_AUTO,
];

export const LIVE_QUOTA_PROVIDERS = ['openrouter', 'antigravity', 'cursor', 'kiro', 'http-ratelimit'] as const;
export type LiveQuotaProvider = (typeof LIVE_QUOTA_PROVIDERS)[number];
