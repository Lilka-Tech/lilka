export const LILKA_HOOKS_EVALS_HELPER = `import { appendFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DotAgentsContext, DotAgentsEvalProposalSummary, DotAgentsEvalsCapability, DotAgentsModelClient } from '@dotagents/sdk';
import {
  type EvalModelPreference,
  evalFilePathForScope,
  formatHourMinute,
  getSessionKey,
  type MemoryScopeKind,
  type ResolvedMemoryScope,
  resolveUserFirstName,
  withInternalExecution,
} from './_scopes';
import { searchFixedTextWithRipgrep } from './_search';

export type EvalPolarity = 'POSITIVE' | 'NEGATIVE' | 'CORRECTION';
export type EvalAxis = 'prompt' | 'memoria' | 'skill' | 'tool' | 'hook' | 'ambiguidade';

export interface CapturedEvalSignal {
  readonly polarity: EvalPolarity;
  readonly axis: EvalAxis;
  readonly scope: MemoryScopeKind;
  readonly summary: string;
}

export interface ParsedEvalEntry {
  readonly timestamp: string;
  readonly polarity: EvalPolarity;
  readonly axis: EvalAxis;
  readonly summary: string;
  readonly sourceFile: string;
}

interface PreviousTurnSnapshot {
  readonly userPrompt: string;
  readonly assistantText: string;
  readonly updatedAt: number;
}

const SESSION_PREVIOUS_TURNS = new Map<string, PreviousTurnSnapshot>();
const MAX_TRACKED_SESSIONS = 256;

const CHECKPOINT_RE = /^#\\s*consolidated-until:\\s*(\\d{2}:\\d{2})\\s*$/;
const EVAL_LINE_RE =
  /^\\[(\\d{2}:\\d{2})\\]\\s+(POSITIVE|NEGATIVE|CORRECTION)\\s*\\|\\s*eixo:(prompt|memoria|skill|tool|hook|ambiguidade)\\s*\\|\\s*(.+)$/;

const SIGNAL_POLARITY_OPTIONS = [
  { id: 'NONE', description: 'Neutral follow-up, normal continuation, sarcasm/irony, or noise with no actionable evaluation signal.' },
  { id: 'POSITIVE', description: 'Clear, sincere user praise or explicit confirmation that the previous response was helpful and right.' },
  { id: 'NEGATIVE', description: 'Clear user dissatisfaction, frustration, reproach, or rejection of the previous response.' },
  { id: 'CORRECTION', description: 'Implicit or explicit correction showing what the assistant misunderstood, missed, or did wrong.' },
] as const;

const SIGNAL_AXIS_OPTIONS = [
  { id: 'prompt', description: 'System prompt behavior, communication tone, verbosity, autonomy, or execution discipline.' },
  { id: 'memoria', description: 'Missing, outdated, or wrong project/user memory, rules, or domain facts.' },
  { id: 'skill', description: 'Missing or flawed reusable procedure, checklist, or workflow skill.' },
  { id: 'tool', description: 'Tool misuse, missing tool capability, wrong parameters, or tool failure handling.' },
  { id: 'hook', description: 'Hook injection, guardrail, compaction, or lifecycle automation issue.' },
  { id: 'ambiguidade', description: 'Unclear requirement or wrong assumption made without asking or verifying.' },
] as const;

const SIGNAL_SCOPE_OPTIONS = [
  { id: 'user', description: 'Personal communication style, language, formatting, or cross-project user preference.' },
  { id: 'project', description: 'Repository conventions, architecture, tools, skills, hooks, or project domain rules.' },
  { id: 'subproject', description: 'Rule or defect specific to the active subproject package/module.' },
] as const;

const ISOLATED_CAPTURE_RUBRIC = [
  'You are an isolated, strictly skeptical evaluation observer inspecting ONE retroactive exchange triple:',
  '(previous_user_turn, previous_assistant_reply, current_user_reaction).',
  'ANTI-BIAS RUBRIC:',
  '- Anti-sycophancy: do NOT invent praise or agree with the assistant. Ignore polite filler ("ok", "thanks, now do X").',
  '- Anti-self-evaluation: judge strictly from observable evidence in the user reaction, never from assistant self-confidence.',
  '- Skepticism on root cause: do NOT blame the wrong layer; detect irony/sarcasm as NONE when ambiguous or unactionable.',
  '- Return ONLY a single plain-text line with NO markdown, NO JSON, NO YAML:',
  '  Either exactly: NONE',
  '  Or: POSITIVE|NEGATIVE|CORRECTION | eixo:prompt|memoria|skill|tool|hook|ambiguidade | escopo:user|project|subproject | <short concrete summary with observable evidence>',
].join('\\n');

const ISOLATED_CONSOLIDATION_RUBRIC = [
  'You are an isolated, skeptical engineering eval judge reviewing session eval logs.',
  'ANTI-BIAS RUBRIC:',
  '- Anti-sycophancy: reject vague praise or generic advice ("be better", "be careful").',
  '- Anti-recency bias: do NOT overreact to a single isolated minor slip unless backed by concrete repeatable evidence.',
  '- Skepticism on root cause: verify the proposed target (agent_prompt, skill, memory, agency, hook, or tool) matches the actual cause.',
  '- Deduplication: reject anything already covered by existing memory, skills, or open eval proposals.',
  '- Output ONLY plain-text lines (NO JSON, NO markdown fences). Either exactly: NONE',
  '- Or up to 3 lines in exact format:',
  '  PROPOSE | target:agent_prompt|skill|memory|agency|hook|tool | axis:prompt|memoria|skill|tool|hook|ambiguidade | title:<concise title> | rationale:<evidence-backed rationale> | change:<concrete ready-to-apply change> | validation:<how reviewer verifies> | risk:<risks or conflicts>',
].join('\\n');

function normalizeWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\\s]+/g, ' ')
    .split(/\\s+/)
    .filter((word) => word.length >= 4);
}

function tokenOverlapRatio(candidate: string, corpus: string): number {
  const words = Array.from(new Set(normalizeWords(candidate)));
  if (words.length === 0) return 0;
  const corpusLower = corpus
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase();
  let hits = 0;
  for (const word of words) {
    if (corpusLower.includes(word)) hits += 1;
  }
  return hits / words.length;
}

function isModelUsable(client: DotAgentsModelClient | undefined): client is DotAgentsModelClient {
  return Boolean(client && client.id !== 'unconfigured' && client.provider !== 'none');
}

export function selectIsolatedEvalModel(
  ctx: DotAgentsContext<Record<string, unknown>>,
  preference: EvalModelPreference,
): DotAgentsModelClient | null {
  if (preference === 'agent') {
    return isModelUsable(ctx.model) ? ctx.model : isModelUsable(ctx.supportModel) ? ctx.supportModel : null;
  }
  if (isModelUsable(ctx.supportModel)) return ctx.supportModel;
  if (isModelUsable(ctx.model)) return ctx.model;
  return null;
}

export function clearEvalSessionTracker(sessionKey: string): void {
  SESSION_PREVIOUS_TURNS.delete(sessionKey);
}

export function resolveRetroactivePair(
  sessionKey: string,
  input: {
    userPrompt?: string;
    assistantText?: string;
    previousUserPrompt?: string;
    previousAssistantText?: string;
  },
): {
  previousUserPrompt: string;
  previousAssistantText: string;
  currentReaction: string;
} | null {
  const currentReaction = (input.userPrompt ?? '').trim();
  const currentAssistant = (input.assistantText ?? '').trim();

  let previousUserPrompt = (input.previousUserPrompt ?? '').trim();
  let previousAssistantText = (input.previousAssistantText ?? '').trim();

  if ((!previousUserPrompt || !previousAssistantText) && sessionKey) {
    const cached = SESSION_PREVIOUS_TURNS.get(sessionKey);
    if (cached) {
      if (!previousUserPrompt) previousUserPrompt = cached.userPrompt;
      if (!previousAssistantText) previousAssistantText = cached.assistantText;
    }
  }

  if (sessionKey && currentReaction && currentAssistant) {
    if (SESSION_PREVIOUS_TURNS.size >= MAX_TRACKED_SESSIONS) {
      const oldest = SESSION_PREVIOUS_TURNS.keys().next().value;
      if (oldest) SESSION_PREVIOUS_TURNS.delete(oldest);
    }
    SESSION_PREVIOUS_TURNS.set(sessionKey, {
      userPrompt: currentReaction,
      assistantText: currentAssistant,
      updatedAt: Date.now(),
    });
  }

  if (!previousUserPrompt || !previousAssistantText || !currentReaction) return null;
  return { previousUserPrompt, previousAssistantText, currentReaction };
}

function deterministicClassifyReaction(pair: {
  previousUserPrompt: string;
  previousAssistantText: string;
  currentReaction: string;
}): CapturedEvalSignal | null {
  const reaction = pair.currentReaction.trim();
  if (reaction.length < 6) return null;
  const lower = reaction.toLowerCase();

  if (/\\b(ironia|sarcasmo|brincadeira|zoando|sqn|k+\\b|haha|rsrs)\\b/i.test(lower)) {
    return null;
  }

  let polarity: EvalPolarity | null = null;
  if (
    /\\b(errado|errou|incorreto|n[aã]o era isso|n[aã]o pedi|na verdade|voc[eê] ignorou|esqueceu|faltou|corrija|corrige|pare de|nunca fa[cç]a|sempre use|em vez de|instead of|you missed|wrong|stop doing|don't)\\b/i.test(
      lower,
    )
  ) {
    polarity = 'CORRECTION';
  } else if (
    /\\b(p[eé]ssimo|horr[ií]vel|terr[ií]vel|lixo|in[uú]til|burro|rid[ií]culo|frustrante|quebrou tudo|piorou|awful|terrible|useless|broken|horrible)\\b/i.test(lower)
  ) {
    polarity = 'NEGATIVE';
  } else if (
    /\\b(perfeito|excelente|mandou muito bem|ficou [oó]timo|muito bom|exatamente isso|impec[aá]vel|spot on|perfect|excellent|nailed it)\\b/i.test(lower) &&
    !/\\b(mas|por[eé]m|contudo|but|however|sqn)\\b/i.test(lower)
  ) {
    polarity = 'POSITIVE';
  }

  if (!polarity) return null;

  let axis: EvalAxis = 'prompt';
  if (/\\b(hook|compacta[cç][aã]o|guardrail|pre-?tool|lifecycle)\\b/i.test(lower)) axis = 'hook';
  else if (/\\b(tool|ferramenta|comando|shell|script|mcp|par[aâ]metro)\\b/i.test(lower)) axis = 'tool';
  else if (/\\b(skill|procedimento|checklist|workflow|passo a passo)\\b/i.test(lower)) axis = 'skill';
  else if (/\\b(mem[oó]ria|lembra|regra|axioma|dom[ií]nio|brief|agents\\.md|facts)\\b/i.test(lower)) axis = 'memoria';
  else if (/\\b(amb[ií]gu|assumiu|pergunt|esclarec|entendeu errado)\\b/i.test(lower)) axis = 'ambiguidade';

  const isPersonalStyle = /\\b(tom|estilo|prolix|verbos|par[aá]grafo|idioma|portugu[eê]s|ingl[eê]s|comunica[cç][aã]o|conciso|objetivo)\\b/i.test(lower);
  const scope: MemoryScopeKind = isPersonalStyle ? 'user' : 'project';

  const compactReaction = reaction.replace(/\\s+/g, ' ').slice(0, 180);
  const compactPrev = pair.previousUserPrompt.replace(/\\s+/g, ' ').slice(0, 80);
  return {
    polarity,
    axis,
    scope,
    summary: compactReaction + ' (sobre turno anterior: "' + compactPrev + '")',
  };
}

function parseIsolatedCaptureLine(raw: string): CapturedEvalSignal | null {
  const firstLine = raw
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('#'));
  if (!firstLine || /^NONE\\b/i.test(firstLine)) return null;
  const match =
    /^(POSITIVE|NEGATIVE|CORRECTION)\\s*\\|\\s*eixo:(prompt|memoria|skill|tool|hook|ambiguidade)\\s*\\|\\s*escopo:(user|project|subproject)\\s*\\|\\s*(.+)$/i.exec(
      firstLine,
    );
  if (!match) return null;
  const summary = match[4].replace(/\\s+/g, ' ').trim();
  if (summary.length < 8) return null;
  return {
    polarity: match[1].toUpperCase() as EvalPolarity,
    axis: match[2].toLowerCase() as EvalAxis,
    scope: match[3].toLowerCase() as MemoryScopeKind,
    summary,
  };
}

export async function evaluateRetroactiveSignal(
  ctx: DotAgentsContext<Record<string, unknown>>,
  pair: { previousUserPrompt: string; previousAssistantText: string; currentReaction: string },
  preference: EvalModelPreference,
): Promise<CapturedEvalSignal | null> {
  return withInternalExecution(async () => {
    const isolatedPayload = [
      'PREVIOUS_USER_TURN: ' + pair.previousUserPrompt.slice(0, 600),
      'PREVIOUS_ASSISTANT_REPLY: ' + pair.previousAssistantText.slice(0, 900),
      'CURRENT_USER_REACTION: ' + pair.currentReaction.slice(0, 600),
    ].join('\\n');

    const preferDecisions = preference === 'decisions' || preference === 'auto';
    if (preferDecisions && ctx.decisions) {
      try {
        const polarityDecision = await ctx.decisions.choice({
          prompt:
            'Classify the user reaction to the previous assistant reply. Ignore polite filler, neutral continuations, irony, or noise.',
          state: isolatedPayload,
          options: SIGNAL_POLARITY_OPTIONS,
          signal: ctx.signal,
        });
        if (polarityDecision.abstained || !polarityDecision.selectedId || polarityDecision.selectedId === 'NONE') {
          return null;
        }
        const polarity = polarityDecision.selectedId as EvalPolarity;

        const [axisDecision, scopeDecision] = await Promise.all([
          ctx.decisions.choice({
            prompt: 'Which root-cause axis best explains this evaluation signal?',
            state: isolatedPayload,
            options: SIGNAL_AXIS_OPTIONS,
            signal: ctx.signal,
          }),
          ctx.decisions.choice({
            prompt: 'Which scope owns this evaluation signal (user personal style vs project vs subproject)?',
            state: isolatedPayload,
            options: SIGNAL_SCOPE_OPTIONS,
            signal: ctx.signal,
          }),
        ]);

        const axis = (!axisDecision.abstained && axisDecision.selectedId ? axisDecision.selectedId : 'prompt') as EvalAxis;
        const scope = (!scopeDecision.abstained && scopeDecision.selectedId ? scopeDecision.selectedId : 'project') as MemoryScopeKind;

        let summary = pair.currentReaction.replace(/\\s+/g, ' ').trim().slice(0, 200);
        const summarizer = selectIsolatedEvalModel(ctx, preference);
        if (summarizer) {
          try {
            const distilled = await summarizer.generateText({
              system:
                'Summarize the evaluation signal and observable evidence in ONE short objective sentence (max 180 chars, plain text, no markdown, no sycophancy).',
              prompt: isolatedPayload,
              temperature: 0,
              maxOutputTokens: 90,
            });
            const cleaned = distilled.text.replace(/\\s+/g, ' ').trim();
            if (cleaned.length >= 8 && !/^NONE\\b/i.test(cleaned)) {
              summary = cleaned.slice(0, 220);
            }
          } catch {}
        }

        return { polarity, axis, scope, summary };
      } catch {}
    }

    const isolatedModel = selectIsolatedEvalModel(ctx, preference);
    if (isolatedModel) {
      try {
        const result = await isolatedModel.generateText({
          system: ISOLATED_CAPTURE_RUBRIC,
          prompt: isolatedPayload,
          temperature: 0,
          maxOutputTokens: 140,
        });
        const parsed = parseIsolatedCaptureLine(result.text);
        if (parsed) return parsed;
        if (/^NONE\\b/im.test(result.text.trim())) return null;
      } catch {}
    }

    return deterministicClassifyReaction(pair);
  });
}

export function selectEvalTargetScope(
  scopes: readonly ResolvedMemoryScope[],
  preferredScope: MemoryScopeKind,
  summary: string,
): ResolvedMemoryScope {
  if (preferredScope === 'user') {
    return scopes.find((entry) => entry.scope === 'user') ?? scopes[scopes.length - 1];
  }
  if (preferredScope === 'subproject') {
    const sub = scopes.find((entry) => entry.scope === 'subproject');
    if (sub) return sub;
  }
  const sub = scopes.find((entry) => entry.scope === 'subproject');
  if (sub && summary.toLowerCase().includes(sub.label.replace(/^subproject:/, '').toLowerCase())) {
    return sub;
  }
  return scopes.find((entry) => entry.scope === 'project') ?? scopes[0];
}

export async function appendEvalSignal(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scopes: readonly ResolvedMemoryScope[],
  signal: CapturedEvalSignal,
  now = new Date(),
): Promise<{ filePath: string; line: string } | null> {
  const targetScope = selectEvalTargetScope(scopes, signal.scope, signal.summary);
  const userFirstName = resolveUserFirstName(ctx);
  const filePath = evalFilePathForScope(targetScope, userFirstName, now);
  const existing = await readFile(filePath, 'utf8').catch(() => '');
  if (existing && tokenOverlapRatio(signal.summary, existing) >= 0.8) {
    return null;
  }
  const line =
    '[' +
    formatHourMinute(now) +
    '] ' +
    signal.polarity +
    ' | eixo:' +
    signal.axis +
    ' | ' +
    signal.summary.replace(/\\r?\\n/g, ' ').trim();
  await mkdir(targetScope.evalsRoot, { recursive: true });
  const prefix = existing.length > 0 && !existing.endsWith('\\n') ? '\\n' : '';
  await appendFile(filePath, prefix + line + '\\n', 'utf8');
  return { filePath, line };
}

export function parsePendingEvalLines(content: string, sourceFile: string): ParsedEvalEntry[] {
  const lines = content.split(/\\r?\\n/);
  let startIndex = 0;
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (CHECKPOINT_RE.test(lines[idx].trim())) {
      startIndex = idx + 1;
    }
  }
  const entries: ParsedEvalEntry[] = [];
  for (let idx = startIndex; idx < lines.length; idx += 1) {
    const trimmed = lines[idx].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = EVAL_LINE_RE.exec(trimmed);
    if (!match) continue;
    entries.push({
      timestamp: match[1],
      polarity: match[2] as EvalPolarity,
      axis: match[3] as EvalAxis,
      summary: match[4].trim(),
      sourceFile,
    });
  }
  return entries;
}

async function collectMarkdownAndTextCorpus(root: string): Promise<string[]> {
  const chunks: string[] = [];
  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.name.endsWith('.md') || entry.name.endsWith('.txt')) {
        if (entry.name === 'history.md') continue;
        const raw = await readFile(fullPath, 'utf8').catch(() => '');
        if (raw.trim()) chunks.push(raw);
      }
    }
  }
  await walk(root);
  return chunks;
}

async function buildDeduplicationCorpus(scopes: readonly ResolvedMemoryScope[]): Promise<string> {
  const parts: string[] = [];
  for (const scope of scopes) {
    for (const filePath of [scope.agentsMdPath, scope.briefPath]) {
      const raw = await readFile(filePath, 'utf8').catch(() => '');
      if (raw.trim()) parts.push(raw);
    }
    parts.push(...(await collectMarkdownAndTextCorpus(scope.domainsRoot)));
    parts.push(...(await collectMarkdownAndTextCorpus(scope.factsRoot)));
    parts.push(...(await collectMarkdownAndTextCorpus(scope.workRoot)));
    parts.push(...(await collectMarkdownAndTextCorpus(scope.skillsRoot)));
  }
  return parts.join('\\n');
}

function isDuplicatedAgainstOpenProposals(
  candidateText: string,
  proposals: readonly DotAgentsEvalProposalSummary[],
): boolean {
  for (const proposal of proposals) {
    if (proposal.status === 'rejected') continue;
    const proposalText = proposal.title + ' ' + proposal.rationale;
    if (tokenOverlapRatio(candidateText, proposalText) >= 0.65) {
      return true;
    }
  }
  return false;
}

async function isDuplicatedAgainstMemoryOrSkills(
  candidateText: string,
  scopes: readonly ResolvedMemoryScope[],
  fullCorpus: string,
): Promise<boolean> {
  if (tokenOverlapRatio(candidateText, fullCorpus) >= 0.72) return true;
  const keywords = normalizeWords(candidateText)
    .sort((a, b) => b.length - a.length)
    .slice(0, 2);
  if (keywords.length === 0) return false;
  const roots = scopes.map((scope) => scope.agentsRoot);
  const matchedFiles = searchFixedTextWithRipgrep(roots, keywords[0], ['evals/**', '**/evals/**', 'history.md']);
  if (!matchedFiles || matchedFiles.length === 0) return false;
  for (const filePath of matchedFiles.slice(0, 12)) {
    const content = await readFile(filePath, 'utf8').catch(() => '');
    for (const line of content.split(/\\r?\\n/)) {
      if (line.trim() && tokenOverlapRatio(candidateText, line) >= 0.72) return true;
    }
  }
  return false;
}

interface CandidateProposalSpec {
  readonly targetType: 'agent_prompt' | 'skill' | 'memory' | 'agency' | 'hook' | 'tool';
  readonly axis: EvalAxis;
  readonly title: string;
  readonly rationale: string;
  readonly change: string;
  readonly validation: string;
  readonly risk: string;
  readonly suggestEvalCase?: boolean;
}

function targetTypeForAxis(axis: EvalAxis): CandidateProposalSpec['targetType'] {
  if (axis === 'skill') return 'skill';
  if (axis === 'memoria') return 'memory';
  if (axis === 'hook') return 'hook';
  if (axis === 'tool') return 'tool';
  return 'agent_prompt';
}

function toProposalSlug(input: string): string {
  return (
    input
      .normalize('NFKD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'proposal'
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function buildExecutableProposedChange(
  proposal: CandidateProposalSpec,
  scope: ResolvedMemoryScope,
  sourceFiles: string[],
  actorId: string | undefined,
): { targetId: string | null; proposedChange: Record<string, unknown> } {
  const base = { axis: proposal.axis, scope: scope.scope, scopeLabel: scope.label, sourceFiles };
  const slug = toProposalSlug(proposal.title);
  if (proposal.targetType === 'agent_prompt') {
    return {
      targetId: actorId && UUID_RE.test(actorId) ? actorId : null,
      proposedChange: { ...base, systemPromptDelta: proposal.change },
    };
  }
  if (proposal.targetType === 'memory') {
    return {
      targetId: null,
      proposedChange: { ...base, path: 'memory.md', body: proposal.change },
    };
  }
  if (proposal.targetType === 'skill') {
    return {
      targetId: null,
      proposedChange: { ...base, action: 'create', name: slug, description: proposal.rationale.slice(0, 200), content: proposal.change },
    };
  }
  if (proposal.targetType === 'hook') {
    return {
      targetId: 'tool_calling_before/' + slug,
      proposedChange: { ...base, event: 'tool_calling_before', slug, ...(proposal.change.includes('defineHook') ? { source: proposal.change } : { note: proposal.change }) },
    };
  }
  if (proposal.targetType === 'tool') {
    return {
      targetId: 'workspace/' + slug,
      proposedChange: { ...base, packSlug: 'workspace', slug, ...(proposal.change.includes('defineTool') ? { source: proposal.change } : { note: proposal.change }) },
    };
  }
  return {
    targetId: null,
    proposedChange: { ...base, action: 'update', description: proposal.change },
  };
}

function parseConsolidatedProposalLines(raw: string): CandidateProposalSpec[] {
  const results: CandidateProposalSpec[] = [];
  for (const line of raw.split(/\\r?\\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^NONE\\b/i.test(trimmed)) continue;
    if (!trimmed.startsWith('PROPOSE')) continue;
    const targetMatch = /target:(agent_prompt|skill|memory|agency|hook|tool)/i.exec(trimmed);
    const axisMatch = /axis:(prompt|memoria|skill|tool|hook|ambiguidade)/i.exec(trimmed);
    const titleMatch = /title:([^|]+)/i.exec(trimmed);
    const rationaleMatch = /rationale:([^|]+)/i.exec(trimmed);
    const changeMatch = /change:([^|]+)/i.exec(trimmed);
    const validationMatch = /validation:([^|]+)/i.exec(trimmed);
    const riskMatch = /risk:([^|]+)/i.exec(trimmed);
    if (!titleMatch || !rationaleMatch || !changeMatch) continue;
    const axis = (axisMatch ? axisMatch[1].toLowerCase() : 'prompt') as EvalAxis;
    const targetType = (targetMatch ? targetMatch[1].toLowerCase() : targetTypeForAxis(axis)) as CandidateProposalSpec['targetType'];
    results.push({
      targetType,
      axis,
      title: titleMatch[1].trim(),
      rationale: rationaleMatch[1].trim(),
      change: changeMatch[1].trim(),
      validation: validationMatch ? validationMatch[1].trim() : 'Verify behavior on a replay of the reported turn.',
      risk: riskMatch ? riskMatch[1].trim() : 'Check for over-constraining unrelated tasks.',
    });
  }
  return results.slice(0, 3);
}

function buildDeterministicProposals(entries: readonly ParsedEvalEntry[]): CandidateProposalSpec[] {
  const actionable = entries.filter((entry) => entry.polarity === 'CORRECTION' || entry.polarity === 'NEGATIVE');
  if (actionable.length === 0) return [];

  const byAxis = new Map<EvalAxis, ParsedEvalEntry[]>();
  for (const entry of actionable) {
    const list = byAxis.get(entry.axis) ?? [];
    list.push(entry);
    byAxis.set(entry.axis, list);
  }

  const proposals: CandidateProposalSpec[] = [];
  for (const [axis, group] of byAxis.entries()) {
    const hasCorrection = group.some((item) => item.polarity === 'CORRECTION');
    if (group.length < 2 && !hasCorrection) continue;
    const primary = group[group.length - 1];
    const recurring = group.length >= 2;
    proposals.push({
      targetType: targetTypeForAxis(axis),
      axis,
      title: 'Refinar ' + axis + ': ' + primary.summary.slice(0, 72),
      rationale: group.map((item) => '[' + item.timestamp + '] ' + item.polarity + ': ' + item.summary).join(' ; '),
      change: 'Incorporar ajuste concreto no eixo ' + axis + ' baseado em: ' + primary.summary,
      validation: recurring
        ? 'Reproduzir cenário equivalente e criar caso de regressão em .agents/evals/suites/ para este eixo recorrente (' + axis + ').'
        : 'Reproduzir cenário equivalente e confirmar aderência sem regressão.',
      risk: 'Validar se a regra não adiciona rigidez excessiva fora deste contexto.',
      suggestEvalCase: recurring,
    });
  }
  return proposals.slice(0, 3);
}

export async function consolidateScopeEvals(
  ctx: DotAgentsContext<{ evals?: DotAgentsEvalsCapability }>,
  scopes: readonly ResolvedMemoryScope[],
  preference: EvalModelPreference,
  now = new Date(),
): Promise<{ proposedCount: number; processedFiles: string[] }> {
  const processedFiles: string[] = [];
  let proposedCount = 0;

  const evalsApi = ctx.host?.evals;
  const openProposals: DotAgentsEvalProposalSummary[] =
    evalsApi && typeof evalsApi.list === 'function'
      ? await evalsApi.list({ projectId: ctx.workspace.projectId ?? null, limit: 100 }).catch(() => [])
      : [];
  const corpus = await buildDeduplicationCorpus(scopes);

  for (const scope of scopes) {
    const files = (await readdir(scope.evalsRoot).catch(() => []))
      .filter((name) => name.endsWith('.txt'))
      .sort();
    if (files.length === 0) continue;

    const pendingByFile: Array<{ filePath: string; entries: ParsedEvalEntry[] }> = [];
    for (const fileName of files) {
      const filePath = join(scope.evalsRoot, fileName);
      const raw = await readFile(filePath, 'utf8').catch(() => '');
      if (!raw.trim()) continue;
      const entries = parsePendingEvalLines(raw, fileName);
      if (entries.length > 0) {
        pendingByFile.push({ filePath, entries });
      }
    }
    if (pendingByFile.length === 0) continue;

    const allPending = pendingByFile.flatMap((item) => item.entries);
    const filteredPending: ParsedEvalEntry[] = [];
    for (const entry of allPending) {
      if (entry.polarity === 'POSITIVE') continue;
      const dupMemory = await isDuplicatedAgainstMemoryOrSkills(entry.summary, scopes, corpus);
      if (dupMemory) continue;
      if (isDuplicatedAgainstOpenProposals(entry.summary, openProposals)) continue;
      filteredPending.push(entry);
    }

    let proposals: CandidateProposalSpec[] = [];
    if (filteredPending.length > 0) {
      proposals = await withInternalExecution(async () => {
        if (ctx.decisions && (preference === 'decisions' || preference === 'auto')) {
          try {
            const worthProposing = await ctx.decisions.predicate({
              prompt:
                'Do these unconsolidated eval signals contain concrete, non-noise evidence justifying a formal eval proposal for user review?',
              state: JSON.stringify({
                scope: scope.label,
                entries: filteredPending.map((e) => ({ polarity: e.polarity, axis: e.axis, summary: e.summary })),
                openProposalTitles: openProposals.slice(0, 20).map((p) => p.title),
              }),
              signal: ctx.signal,
            });
            if (!worthProposing.value && (worthProposing.confidence ?? 0.5) >= 0.7) {
              return [];
            }
          } catch {}
        }

        const judgeModel = selectIsolatedEvalModel(ctx, preference);
        if (judgeModel) {
          try {
            const promptText = [
              'SCOPE: ' + scope.label,
              'EVAL_SIGNALS:',
              ...filteredPending.map((e) => '[' + e.timestamp + '] ' + e.polarity + ' | eixo:' + e.axis + ' | ' + e.summary),
              'OPEN_PROPOSALS:',
              ...(openProposals.slice(0, 20).map((p) => '- ' + p.title) || ['(none)']),
            ].join('\\n');
            const response = await judgeModel.generateText({
              system: ISOLATED_CONSOLIDATION_RUBRIC,
              prompt: promptText,
              temperature: 0,
              maxOutputTokens: 450,
            });
            const parsed = parseConsolidatedProposalLines(response.text);
            if (parsed.length > 0) return parsed;
            if (/^NONE\\b/im.test(response.text.trim())) return [];
          } catch {}
        }

        return buildDeterministicProposals(filteredPending);
      });
    }

    if (evalsApi && typeof evalsApi.propose === 'function') {
      const axisCounts = new Map<EvalAxis, number>();
      for (const entry of filteredPending) {
        axisCounts.set(entry.axis, (axisCounts.get(entry.axis) ?? 0) + 1);
      }
      for (const proposal of proposals) {
        const isRecurring = proposal.suggestEvalCase || (axisCounts.get(proposal.axis) ?? 0) >= 2;
        const candidateText = proposal.title + ' ' + proposal.rationale + ' ' + proposal.change;
        if (await isDuplicatedAgainstMemoryOrSkills(candidateText, scopes, corpus)) continue;
        if (isDuplicatedAgainstOpenProposals(candidateText, openProposals)) continue;
        try {
          const executable = buildExecutableProposedChange(
            proposal,
            scope,
            pendingByFile.map((item) => item.filePath),
            ctx.actor.id,
          );
          const created = await evalsApi.propose({
            projectId: scope.scope === 'user' ? null : (ctx.workspace.projectId ?? null),
            source: 'agent',
            targetType: proposal.targetType,
            targetId: executable.targetId,
            targetName: ctx.actor.name,
            title: proposal.title,
            rationale: proposal.rationale,
            proposedChange: executable.proposedChange,
            validationPlan:
              isRecurring && !proposal.validation.includes('.agents/evals/suites/')
                ? proposal.validation + ' Sugestão opcional: crie um caso de eval de regressão em .agents/evals/suites/ para o eixo ' + proposal.axis + '.'
                : proposal.validation,
            riskAssessment: proposal.risk,
            metadata: {
              requiresReview: true,
              origin: 'lilka-hooks/consolidate_evals',
              evalScope: scope.scope,
              conversationId: ctx.session.conversationId,
              ...(isRecurring ? { suggestEvalCase: true, recurringAxisCount: axisCounts.get(proposal.axis) ?? 2 } : {}),
            },
          });
          proposedCount += 1;
          openProposals.push({
            id: created.id,
            title: created.title,
            targetType: created.targetType,
            targetId: created.targetId,
            targetName: ctx.actor.name,
            rationale: proposal.rationale,
            status: created.status,
            projectId: scope.scope === 'user' ? null : (ctx.workspace.projectId ?? null),
          });
        } catch (error) {
          ctx.log.warn('Failed to submit eval proposal', {
            title: proposal.title,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    const checkpoint = '# consolidated-until: ' + formatHourMinute(now);
    for (const item of pendingByFile) {
      const current = await readFile(item.filePath, 'utf8').catch(() => '');
      const prefix = current.length > 0 && !current.endsWith('\\n') ? '\\n' : '';
      await appendFile(item.filePath, prefix + checkpoint + '\\n', 'utf8');
      processedFiles.push(item.filePath);
    }
  }

  return { proposedCount, processedFiles };
}
`;
