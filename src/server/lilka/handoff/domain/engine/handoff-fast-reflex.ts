import type { HandoffAction } from '@/shared/models/handoff.schema';
import type { DesktopAppInfo } from '../contracts/desktop-control.port';
import type { HandoffActiveApp } from '../contracts/handoff-cognition.port';

export interface FastReflexMatch {
  readonly action: HandoffAction;
  readonly replyText: string;
  readonly intent: string;
}

const COMPOUND_OR_COMPLEX_PATTERN =
  /\b(e\s+depois|depois\s+(?:de|clique|digite|escreva|abra)|ent[aã]o\s+(?:clique|digite|escreva|abra)|and\s+then|then\s+(?:click|type|open)|escreva|digite|redija|responda|resuma|explique|analise|envie|mande|apague|delete|exclua|remova|clique|clica|click|onde\s+fica|where\s+is|show\s+me|mostre)\b/i;

const APP_ALIAS_MAP: ReadonlyArray<{ readonly aliases: readonly RegExp[]; readonly runningCandidates: readonly string[] }> = [
  { aliases: [/\blilka\b/i, /\belectron\b/i], runningCandidates: ['lilka', 'electron'] },
  { aliases: [/\bchrome\b/i, /\bgoogle\s+chrome\b/i], runningCandidates: ['google chrome', 'chrome'] },
  { aliases: [/\bsafari\b/i], runningCandidates: ['safari'] },
  { aliases: [/\bzed\b/i], runningCandidates: ['zed'] },
  { aliases: [/\bvs\s*code\b/i, /\bvisual\s+studio\s+code\b/i, /\bcode\b/i], runningCandidates: ['visual studio code', 'code'] },
  { aliases: [/\bslack\b/i], runningCandidates: ['slack'] },
  { aliases: [/\bfinder\b/i], runningCandidates: ['finder'] },
  { aliases: [/\bterminal\b/i], runningCandidates: ['terminal'] },
  { aliases: [/\biterm\b/i], runningCandidates: ['iterm2', 'iterm'] },
  { aliases: [/\bghostty\b/i], runningCandidates: ['ghostty'] },
  { aliases: [/\bwarp\b/i], runningCandidates: ['warp'] },
  { aliases: [/\bfigma\b/i], runningCandidates: ['figma'] },
  { aliases: [/\bnotion\b/i], runningCandidates: ['notion'] },
  { aliases: [/\bspotify\b/i], runningCandidates: ['spotify'] },
  { aliases: [/\bnotes\b/i, /\bnotas\b/i], runningCandidates: ['notes'] },
  { aliases: [/\bmail\b/i, /\bemail\b/i], runningCandidates: ['mail'] },
  { aliases: [/\bdiscord\b/i], runningCandidates: ['discord'] },
  { aliases: [/\bwhatsapp\b/i], runningCandidates: ['whatsapp'] },
  { aliases: [/\barc\b/i], runningCandidates: ['arc'] },
  { aliases: [/\bcursor\b/i], runningCandidates: ['cursor'] },
  { aliases: [/\blinear\b/i], runningCandidates: ['linear'] },
];

function resolveMentionedRunningApp(prompt: string, runningApps: readonly DesktopAppInfo[]): string | null {
  const lowerApps = runningApps.map((app) => ({ raw: app.name, lower: app.name.trim().toLowerCase() }));

  // Check explicit known app aliases first (e.g. "Lilka" -> "Electron" in dev or "Lilka" in packaged app).
  for (const entry of APP_ALIAS_MAP) {
    if (!entry.aliases.some((re) => re.test(prompt))) continue;
    for (const candidate of entry.runningCandidates) {
      const exact = lowerApps.find((a) => a.lower === candidate);
      if (exact) return exact.raw;
      const partial = lowerApps.find((a) => a.lower.includes(candidate));
      if (partial) return partial.raw;
    }
  }

  // Fallback: check direct substring match against any running app name (>= 3 chars).
  const lowerPrompt = prompt.toLowerCase();
  for (const app of lowerApps) {
    if (app.lower.length < 3) continue;
    const escaped = app.lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(lowerPrompt)) {
      return app.raw;
    }
  }
  return null;
}

function pressKeyMatch(intent: string, key: string, modifiers: string[] | undefined, app: string | undefined, replyText: string): FastReflexMatch {
  return {
    intent,
    action: {
      kind: 'press_key',
      key,
      ...(modifiers && modifiers.length > 0 ? { modifiers } : {}),
      ...(app ? { app } : {}),
    },
    replyText,
  };
}

function hasExplicitWindowTarget(prompt: string, mentionedApp: string | null): boolean {
  if (mentionedApp) return true;
  const wordCount = prompt.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 4) return true;
  return /\b(janela|aba|tela|app|aplicativo|programa|window|tab|this|isso|essa|esta|este|esse)\b/i.test(prompt);
}

function matchWindowReflex(prompt: string, targetApp: string | undefined, mentionedApp: string | null, labelApp: string): FastReflexMatch | null {
  if (/\b(minimiz[ae]\w*|recolh[ae]\w*)\b/i.test(prompt) && hasExplicitWindowTarget(prompt, mentionedApp)) {
    return pressKeyMatch('minimize_window', 'm', ['command'], targetApp, `Minimizando ${labelApp}.`);
  }
  if (/\b(escond[ae]\w*|ocult[ae]\w*|hide)\b/i.test(prompt) && hasExplicitWindowTarget(prompt, mentionedApp)) {
    return pressKeyMatch('hide_app', 'h', ['command'], targetApp, `Ocultando ${labelApp}.`);
  }
  if (/\b(nova\s+aba|abre?\s+(?:uma\s+)?nova\s+aba|new\s+tab|open\s+(?:a\s+)?new\s+tab)\b/i.test(prompt)) {
    return pressKeyMatch('new_tab', 't', ['command'], targetApp, 'Abrindo nova aba.');
  }
  if (/\b(reabr[ae]\w*\s+(?:a\s+)?(?:[úu]ltima\s+)?aba|reopen\s+(?:closed\s+)?tab)\b/i.test(prompt)) {
    return pressKeyMatch('reopen_tab', 't', ['command', 'shift'], targetApp, 'Reabrindo última aba.');
  }
  if (/\b(fech[ae]\w*\s+(?:essa\s+|esta\s+|a\s+)?(?:aba|janela)|close\s+(?:this\s+)?(?:tab|window))\b/i.test(prompt)) {
    return pressKeyMatch('close_tab', 'w', ['command'], targetApp, 'Fechando aba.');
  }
  if (/\b(recarreg[ae]\w*|atualiz[ae]\w*\s+(?:a\s+)?p[áa]gina|reload|refresh)\b/i.test(prompt)) {
    return pressKeyMatch('reload', 'r', ['command'], targetApp, 'Recarregando.');
  }
  if (/\b(tela\s+cheia|full\s*screen)\b/i.test(prompt)) {
    return pressKeyMatch('fullscreen', 'f', ['control', 'command'], targetApp, 'Alternando tela cheia.');
  }
  return null;
}

function matchEditAndNavReflex(prompt: string, targetApp: string | undefined): FastReflexMatch | null {
  if (/\b(desfaz\w*|desfa[çc]a|undo)\b/i.test(prompt)) {
    return pressKeyMatch('undo', 'z', ['command'], targetApp, 'Desfazendo.');
  }
  if (/\b(refaz\w*|refa[çc]a|redo)\b/i.test(prompt)) {
    return pressKeyMatch('redo', 'z', ['command', 'shift'], targetApp, 'Refazendo.');
  }
  if (/\b(copi[ae]\w*|copy)\b/i.test(prompt) && !/\bcol[ae]\w*\b/i.test(prompt)) {
    return pressKeyMatch('copy', 'c', ['command'], targetApp, 'Copiado.');
  }
  if (/\b(col[ae]\w*|paste)\b/i.test(prompt)) {
    return pressKeyMatch('paste', 'v', ['command'], targetApp, 'Colando.');
  }
  if (/\b(salv[ae]\w*|save)\b/i.test(prompt)) {
    return pressKeyMatch('save', 's', ['command'], targetApp, 'Salvando.');
  }
  if (/\b(selecion[ae]\w*\s+tudo|select\s+all)\b/i.test(prompt)) {
    return pressKeyMatch('select_all', 'a', ['command'], targetApp, 'Selecionando tudo.');
  }
  if (/\b(volt[ae]\w*\s+(?:uma\s+)?p[áa]gina|go\s+back)\b/i.test(prompt)) {
    return pressKeyMatch('back', '[', ['command'], targetApp, 'Voltando.');
  }
  if (/\b(avan[çc][ae]\w*\s+(?:uma\s+)?p[áa]gina|go\s+forward)\b/i.test(prompt)) {
    return pressKeyMatch('forward', ']', ['command'], targetApp, 'Avançando.');
  }
  if (/\b(rol[ae]\w*\s+(?:pra\s+|para\s+)?baixo|des[çc][ae]\w*\s+(?:a\s+)?(?:tela|p[áa]gina)|scroll\s+down|page\s+down)\b/i.test(prompt)) {
    return {
      intent: 'scroll_down',
      action: { kind: 'scroll', deltaY: -480, ...(targetApp ? { app: targetApp } : {}) },
      replyText: 'Rolando para baixo.',
    };
  }
  if (/\b(rol[ae]\w*\s+(?:pra\s+|para\s+)?cima|sub[ae]\w*\s+(?:a\s+)?(?:tela|p[áa]gina)|scroll\s+up|page\s+up)\b/i.test(prompt)) {
    return {
      intent: 'scroll_up',
      action: { kind: 'scroll', deltaY: 480, ...(targetApp ? { app: targetApp } : {}) },
      replyText: 'Rolando para cima.',
    };
  }
  return null;
}

/**
 * Tier-0 deterministic OS reflex matcher for Handoff (< 2ms, zero LLM/AX latency).
 * Matches unambiguous single-step macOS control commands (window, tab, scroll, edit)
 * while yielding any compound, creative, or target-clicking command to Laya/LLM.
 */
export function matchFastDesktopReflex(
  userPrompt: string,
  activeApp: HandoffActiveApp | null | undefined,
  runningApps: readonly DesktopAppInfo[],
): FastReflexMatch | null {
  const trimmed = userPrompt.trim();
  if (!trimmed || trimmed.length > 180) return null;
  if (COMPOUND_OR_COMPLEX_PATTERN.test(trimmed)) return null;

  const mentionedApp = resolveMentionedRunningApp(trimmed, runningApps);
  const targetApp = mentionedApp ?? (activeApp?.appName?.trim() || runningApps.find((a) => a.active)?.name);
  const labelApp = /\blilka\b/i.test(trimmed) ? 'o Lilka' : targetApp || 'a janela';

  return matchWindowReflex(trimmed, targetApp, mentionedApp, labelApp) ?? matchEditAndNavReflex(trimmed, targetApp);
}
