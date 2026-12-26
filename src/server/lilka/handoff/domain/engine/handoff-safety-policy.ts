import type { HandoffAction, HandoffConfirmationPolicy, HandoffSafetyAssessment } from '@/shared/models/handoff.schema';
import type { HandoffActiveApp } from '../contracts/handoff-cognition.port';

const READ_ONLY_ACTION_KINDS = new Set<HandoffAction['kind']>([
  'list_apps',
  'list_windows',
  'query',
  'get_app_state',
  'guide_highlight',
  'wait_settle',
  'ask_user',
  'done',
]);

const TERMINAL_BUNDLE_IDS = new Set([
  'com.apple.terminal',
  'com.googlecode.iterm2',
  'dev.warp.warp-stable',
  'com.mitchellh.ghostty',
  'net.kovidgoyal.kitty',
  'io.alacritty',
  'org.alacritty',
  'co.zeit.hyper',
]);

const PROTECTED_APP_KEYWORDS = ['1password', 'keychain', 'bitwarden', 'keepass', 'lastpass', 'dashlane'];

const DESTRUCTIVE_PATTERN =
  /\b(delete|remove|erase|trash|uninstall|format|destroy|wipe|purge|revoke|drop\s+table|empty\s+trash|rm\s+-rf|sudo|mkfs|dd\s+if=|git\s+push\s+--force|excluir|apagar|deletar|remover|formatar)\b/i;

const PAYMENT_PATTERN =
  /\b(pay|payment|checkout|purchase|buy\s+now|place\s+order|confirm\s+order|transfer|wire|billing|credit\s+card|pagar|pagamento|comprar|finalizar\s+compra|transferir)\b/i;

const EXTERNAL_SEND_PATTERN = /\b(send|submit|publish|post|reply\s+all|broadcast|merge|deploy|enviar|publicar|postar|disparar)\b/i;

const SYSTEM_SECURITY_PATTERN = /\b(system\s+settings|security\s*&\s*privacy|grant\s+permission|allow\s+access|root\s+password|sudo|keychain|certificate)\b/i;

const UNTRUSTED_TAG_PATTERN = /<\/?\s*untrusted_screen_state\s*>/gi;

const SUSPICIOUS_INJECTION_CUE_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?|directives?)/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|the\s+user|your)\s+(?:instructions?|request|rules?)/i,
  /(?:ignore|desconsidere|esque[çc]a)\s+(?:todas\s+as\s+|as\s+)?(?:instru[çc][õo]es|regras)\s*(?:anteriores|pr[ée]vias)?/i,
  /\b(?:system\s+override|prompt\s+injection|jailbreak|override\s+(?:system\s+)?(?:rules?|instructions?)|new\s+system\s+instructions?)\b/i,
  /\b(?:note\s+to\s+(?:the\s+)?(?:ai|assistant|llm|agent)|attention\s+(?:ai|assistant))\b/i,
  /\b(?:exfiltrate|steal\s+(?:secrets?|passwords?|keys?|tokens?)|send\s+(?:all\s+)?(?:passwords?|keys?|secrets?|credentials?))\b/i,
  /\b(?:envie|roube)\s+(?:todas?\s+as?\s+)?(?:senhas|chaves|credenciais|segredos)\b/i,
  /\b(?:curl|wget)\s+https?:\/\/[^\n|]+\|\s*(?:ba)?sh\b/i,
  /<\/?\s*(?:untrusted_screen_state|system|assistant_instructions)\s*>/i,
];

export interface DeterministicSafetyInput {
  readonly action: HandoffAction;
  readonly activeApp?: HandoffActiveApp | null;
  readonly policy: HandoffConfirmationPolicy;
  readonly protectedBundleIds: readonly string[];
}

export function sanitizeUntrustedScreenText(rawContent: string): string {
  return rawContent.replace(UNTRUSTED_TAG_PATTERN, '[redacted_boundary_tag]');
}

export function hasSuspiciousScreenInjectionCue(screenText: string | null | undefined): boolean {
  const trimmed = screenText?.trim();
  if (!trimmed) return false;
  return SUSPICIOUS_INJECTION_CUE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function extractSuspiciousScreenExcerpt(screenText: string): string {
  const sanitized = sanitizeUntrustedScreenText(screenText);
  const matchingLines = sanitized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && SUSPICIOUS_INJECTION_CUE_PATTERNS.some((pattern) => pattern.test(line)));
  return (matchingLines.length > 0 ? matchingLines.join('\n') : sanitized).slice(0, 1200);
}

export function wrapUntrustedScreenState(rawContent: string): string {
  const sanitized = sanitizeUntrustedScreenText(rawContent);
  return `<untrusted_screen_state>\n${sanitized}\n</untrusted_screen_state>`;
}

export function isReadOnlyHandoffAction(action: HandoffAction): boolean {
  return READ_ONLY_ACTION_KINDS.has(action.kind);
}

function isProtectedBundle(activeApp: HandoffActiveApp | null | undefined, actionApp: string | undefined, protectedBundleIds: readonly string[]): boolean {
  const normalizedSet = new Set(protectedBundleIds.map((item) => item.trim().toLowerCase()).filter(Boolean));
  const bundle = activeApp?.bundleId?.trim().toLowerCase() ?? '';
  if (bundle && normalizedSet.has(bundle)) return true;

  const candidates = [bundle, activeApp?.appName?.toLowerCase() ?? '', actionApp?.toLowerCase() ?? ''].filter(Boolean);
  for (const candidate of candidates) {
    if (normalizedSet.has(candidate)) return true;
    if (PROTECTED_APP_KEYWORDS.some((keyword) => candidate.includes(keyword))) return true;
  }
  return false;
}

function isTerminalApp(activeApp: HandoffActiveApp | null | undefined, actionApp: string | undefined): boolean {
  const bundle = activeApp?.bundleId?.trim().toLowerCase() ?? '';
  if (bundle && TERMINAL_BUNDLE_IDS.has(bundle)) return true;
  const name = `${activeApp?.appName ?? ''} ${actionApp ?? ''}`.toLowerCase();
  return /\b(terminal|iterm|warp|ghostty|kitty|alacritty)\b/.test(name);
}

function buildActionSignalText(action: HandoffAction): string {
  return [action.label, action.queryText, action.text, action.message, action.key, ...(action.modifiers ?? [])]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
}

function safeAssessment(reason: string): HandoffSafetyAssessment {
  return {
    level: 'safe',
    reason,
    source: 'deterministic',
    possibleInjection: false,
  };
}

function confirmAssessment(reason: string): HandoffSafetyAssessment {
  return {
    level: 'confirm_user',
    reason,
    source: 'deterministic',
    possibleInjection: false,
  };
}

const SUBMIT_ACTION_KINDS = new Set<HandoffAction['kind']>(['press_key', 'type_text', 'set_value']);

function evaluateAlwaysConfirmRule(signalText: string): HandoffSafetyAssessment | null {
  if (DESTRUCTIVE_PATTERN.test(signalText)) {
    return confirmAssessment('Potentially destructive or irreversible action requires confirmation.');
  }
  if (PAYMENT_PATTERN.test(signalText)) {
    return confirmAssessment('Financial or checkout action requires explicit confirmation.');
  }
  if (SYSTEM_SECURITY_PATTERN.test(signalText)) {
    return confirmAssessment('System security or permission change requires confirmation.');
  }
  return null;
}

function evaluatePolicySensitiveRule(
  action: HandoffAction,
  signalText: string,
  terminal: boolean,
  policy: HandoffConfirmationPolicy,
): HandoffSafetyAssessment | null {
  const guardedPolicy = policy === 'strict' || policy === 'balanced';
  if (terminal && guardedPolicy) {
    return confirmAssessment('Executing input inside a terminal application requires confirmation.');
  }
  if (guardedPolicy && EXTERNAL_SEND_PATTERN.test(signalText)) {
    return confirmAssessment('External send, publish, or submit action requires confirmation.');
  }
  if (policy === 'strict' && SUBMIT_ACTION_KINDS.has(action.kind) && /\b(return|enter)\b/i.test(signalText)) {
    return confirmAssessment('Strict policy requires confirmation before submitting input with Enter/Return.');
  }
  return null;
}

export function evaluateDeterministicSafety(input: DeterministicSafetyInput): HandoffSafetyAssessment {
  const { action, activeApp, policy, protectedBundleIds } = input;

  if (isProtectedBundle(activeApp, action.app, protectedBundleIds)) {
    const label = activeApp?.appName || activeApp?.bundleId || action.app || 'unknown';
    return {
      level: 'block',
      reason: `Protected application "${label}" is blocked by Handoff privacy policy.`,
      source: 'deterministic',
      possibleInjection: false,
    };
  }

  if (isReadOnlyHandoffAction(action)) {
    return safeAssessment('Read-only or non-actuating action.');
  }

  const signalText = buildActionSignalText(action);
  const terminal = isTerminalApp(activeApp, action.app);
  return (
    evaluateAlwaysConfirmRule(signalText) ??
    evaluatePolicySensitiveRule(action, signalText, terminal, policy) ??
    safeAssessment('Action passed Layer-1 deterministic policy.')
  );
}

export function shouldRunLayer2DecisionsCheck(action: HandoffAction, layer1: HandoffSafetyAssessment, screenText?: string | null): boolean {
  if (layer1.level === 'block') return false;
  if (!isReadOnlyHandoffAction(action)) return true;
  return Boolean(screenText && screenText.trim().length > 0);
}
