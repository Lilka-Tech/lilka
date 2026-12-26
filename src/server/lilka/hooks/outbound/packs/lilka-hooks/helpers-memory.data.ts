export const LILKA_HOOKS_FACTS_HELPER = `import { access, appendFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';
import {
  factFilePathForScope,
  formatHourMinute,
  getScopeMemoryRoots,
  type MemoryScopeKind,
  type ResolvedMemoryScope,
  resolveUserFirstName,
  withInternalExecution,
} from './_scopes';
import {
  isSemanticallyDuplicateText,
  normalizeForComparison,
  readAllIndexedCorpusLines,
  searchFixedTextWithRipgrepAsync,
  significantTokens,
} from './_search';

export interface CandidateFact {
  readonly scope: MemoryScopeKind;
  readonly text: string;
}

const USER_PREFERENCE_HINT =
  /\\b(?:prefere|preferencia|estilo|tom|portugues|ingles|idioma|nao precisa pedir|sem pedir permissao|conciso|objetivo|direto|always ask|never ask|prefer|style|tone|response format|communication)\\b/i;
const SIGNAL_HINT =
  /\\b(?:porque|because|motivo|decidiu|definiu|descoberto|descoberta|passou a|alterado|aumentado|reduzido|regra|sempre|nunca|evitar|timeout|http\\s*\\d{3}|erro|falha|contrato|workaround|invariante|prefer|must|never|always|discovered|changed from|increased|decreased)\\b/i;

async function existingRoots(paths: readonly string[]): Promise<string[]> {
  const present: string[] = [];
  for (const target of paths) {
    const ok = await access(target)
      .then(() => true)
      .catch(() => false);
    if (ok) present.push(target);
  }
  return present;
}

export async function isFactDuplicated(candidateText: string, scopes: readonly ResolvedMemoryScope[]): Promise<boolean> {
  const normalized = normalizeForComparison(candidateText);
  if (!normalized || normalized.length < 12) return true;

  const searchDirs = await existingRoots(
    scopes.flatMap((scope) => [...getScopeMemoryRoots(scope), scope.skillsRoot]),
  );
  const singleFiles = await existingRoots(scopes.map((scope) => join(scope.agentsRoot, 'agents.md')));
  const rgTargets = [...searchDirs, ...singleFiles];

  const excludedRollup = new Set(['history.md']);

  if (rgTargets.length > 0) {
    const exactHit = await searchFixedTextWithRipgrepAsync(rgTargets, candidateText.trim(), ['history.md']);
    if (exactHit && exactHit.length > 0) return true;
  }

  const corpus = await readAllIndexedCorpusLines(searchDirs, singleFiles, excludedRollup);
  for (const entry of corpus) {
    if (isSemanticallyDuplicateText(candidateText, entry.line)) {
      return true;
    }
  }
  return false;
}

export function selectExclusiveScope(
  requestedScope: MemoryScopeKind,
  scopes: readonly ResolvedMemoryScope[],
): ResolvedMemoryScope | null {
  const exact = scopes.find((entry) => entry.scope === requestedScope);
  if (exact) return exact;
  if (requestedScope === 'subproject') {
    return scopes.find((entry) => entry.scope === 'project') ?? scopes.find((entry) => entry.scope === 'user') ?? null;
  }
  return scopes[0] ?? null;
}

export function formatPureFactLine(text: string, now = new Date()): string {
  const cleaned = text
    .replace(/^\\[\\d{2}:\\d{2}(?::\\d{2})?\\]\\s*/, '')
    .replace(/\\s+/g, ' ')
    .trim();
  return \`[\${formatHourMinute(now)}] \${cleaned}\`;
}

export function extractDeterministicFacts(input: {
  userPrompt?: string;
  assistantText?: string;
  toolSummary?: string;
  hasSubproject: boolean;
  hasProject: boolean;
}): CandidateFact[] {
  const combined = [input.userPrompt ?? '', input.assistantText ?? '', input.toolSummary ?? '']
    .join('\\n')
    .split(/(?:\\r?\\n|(?<=[.!?])\\s+)/)
    .map((line) => line.replace(/^[-*•]\\s*/, '').trim())
    .filter((line) => line.length >= 24 && line.length <= 360);

  const results: CandidateFact[] = [];
  const seen = new Set<string>();
  for (const sentence of combined) {
    if (!SIGNAL_HINT.test(sentence) && !USER_PREFERENCE_HINT.test(sentence)) continue;
    if (significantTokens(sentence).size < 4) continue;
    const key = normalizeForComparison(sentence);
    if (seen.has(key)) continue;
    seen.add(key);
    const scope: MemoryScopeKind = USER_PREFERENCE_HINT.test(sentence)
      ? 'user'
      : input.hasSubproject
        ? 'subproject'
        : input.hasProject
          ? 'project'
          : 'user';
    results.push({ scope, text: sentence });
    if (results.length >= 4) break;
  }
  return results;
}

export async function extractModelFacts(
  ctx: DotAgentsContext<Record<string, unknown>>,
  input: {
    userPrompt?: string;
    assistantText?: string;
    toolSummary?: string;
    hasSubproject: boolean;
    hasProject: boolean;
  },
): Promise<CandidateFact[] | null> {
  const engine = ctx.supportModel ?? (ctx.model.id !== 'unconfigured' ? ctx.model : undefined);
  if (!engine) return null;
  const source = [
    input.userPrompt ? \`USER: \${input.userPrompt}\` : '',
    input.assistantText ? \`ASSISTANT: \${input.assistantText}\` : '',
    input.toolSummary ? \`TOOL: \${input.toolSummary}\` : '',
  ]
    .filter(Boolean)
    .join('\\n\\n');
  if (!source.trim()) return [];

  try {
    const response = await withInternalExecution(() =>
      engine.generateText({
        system: [
          'Extract only genuinely new durable facts, decisions, user preferences, or technical discoveries (including technical rationale when present).',
          'Return at most 4 lines in the exact format: SCOPE | fact text',
          'SCOPE must be one of: user, project, subproject.',
          'Output NONE if nothing durable and new was learned.',
        ].join('\\n'),
        prompt: source.slice(0, 6_000),
        temperature: 0.1,
        maxOutputTokens: 320,
      }),
    );
    const text = response.text.trim();
    if (!text || /^NONE$/i.test(text)) return [];
    const facts: CandidateFact[] = [];
    for (const line of text.split(/\\r?\\n/)) {
      const match = /^\\s*(user|project|subproject)\\s*\\|\\s*(.+)$/i.exec(line.trim());
      if (!match) continue;
      const rawScope = match[1].toLowerCase() as MemoryScopeKind;
      const resolvedScope: MemoryScopeKind =
        rawScope === 'subproject' && !input.hasSubproject
          ? input.hasProject
            ? 'project'
            : 'user'
          : rawScope === 'project' && !input.hasProject
            ? 'user'
            : rawScope;
      const factText = match[2].trim();
      if (factText.length >= 16) {
        facts.push({ scope: resolvedScope, text: factText });
      }
    }
    return facts;
  } catch {
    return null;
  }
}

export async function appendDeduplicatedFacts(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scopes: readonly ResolvedMemoryScope[],
  candidates: readonly CandidateFact[],
  now = new Date(),
): Promise<Array<{ path: string; line: string; scope: MemoryScopeKind }>> {
  const userFirstName = resolveUserFirstName(ctx);
  const written: Array<{ path: string; line: string; scope: MemoryScopeKind }> = [];
  const batchSeen: string[] = [];

  for (const candidate of candidates) {
    if (batchSeen.some((previous) => isSemanticallyDuplicateText(candidate.text, previous))) continue;
    if (await isFactDuplicated(candidate.text, scopes)) continue;
    const targetScope = selectExclusiveScope(candidate.scope, scopes);
    if (!targetScope) continue;
    const filePath = factFilePathForScope(targetScope, userFirstName, now);
    const line = formatPureFactLine(candidate.text, now);
    await mkdir(dirname(filePath), { recursive: true });
    await appendFile(filePath, \`\${line}\\n\`, 'utf8');
    batchSeen.push(candidate.text);
    written.push({ path: filePath, line, scope: targetScope.scope });
  }

  return written;
}
`;

export const LILKA_HOOKS_WORK_HISTORY_HELPER = `import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { formatDateStamp, formatHourMinute, type ResolvedMemoryScope } from './_scopes';

export function truncateWorkHistoryToCeiling(existingSource: string, newEntry: string, maxBytes: number): string {
  const ceiling = Math.max(256, maxBytes);
  const blocks = existingSource
    .replaceAll('\\r\\n', '\\n')
    .split(/\\n(?=## )/g)
    .map((block) => block.trim())
    .filter(Boolean);
  const trimmedEntry = newEntry.trim();
  if (trimmedEntry) blocks.push(trimmedEntry);

  let combined = blocks.join('\\n\\n');
  while (blocks.length > 1 && Buffer.byteLength(\`\${combined}\\n\`, 'utf8') > ceiling) {
    blocks.shift();
    combined = blocks.join('\\n\\n');
  }

  if (Buffer.byteLength(\`\${combined}\\n\`, 'utf8') > ceiling) {
    const budget = Math.max(1, ceiling - 1);
    const sliced = Buffer.from(combined, 'utf8').subarray(0, budget).toString('utf8').replace(/[\\uFFFD]+$/, '').trimEnd();
    return \`\${sliced}\\n\`;
  }

  return combined ? \`\${combined}\\n\` : '';
}

export function buildWorkHistoryEntry(input: {
  scopeLabel: string;
  conversationId?: string | null;
  userPrompt?: string;
  assistantText?: string;
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const stamp = \`\${formatDateStamp(now)} \${formatHourMinute(now)}\`;
  const summarySource = firstNonEmptyLine(input.userPrompt || input.assistantText || 'Turno concluído');
  const outcomeSource = firstNonEmptyLine(input.assistantText || '');
  const lines = [
    \`## \${stamp} — \${summarySource.slice(0, 140)}\`,
    \`- Escopo: \${input.scopeLabel}\`,
    ...(input.conversationId ? [\`- Sessão: \${input.conversationId}\`] : []),
    ...(outcomeSource && outcomeSource !== summarySource ? [\`- Resultado: \${outcomeSource.slice(0, 200)}\`] : []),
  ];
  return lines.join('\\n');
}

function firstNonEmptyLine(text: string): string {
  return (
    text
      .split(/\\r?\\n/)
      .map((line) => line.replace(/^[#>*\\-\\s]+/, '').trim())
      .find(Boolean) ?? ''
  );
}

export async function updateScopeWorkHistories(input: {
  scopes: readonly ResolvedMemoryScope[];
  maxBytes: number;
  conversationId?: string | null;
  userPrompt?: string;
  assistantText?: string;
  now?: Date;
}): Promise<Array<{ path: string; bytes: number }>> {
  const targets: ResolvedMemoryScope[] = [];
  const activeScope = input.scopes[0];
  const userScope = input.scopes.find((scope) => scope.scope === 'user');
  if (activeScope) targets.push(activeScope);
  if (userScope && userScope.agentsRoot !== activeScope?.agentsRoot) {
    targets.push(userScope);
  }

  const results: Array<{ path: string; bytes: number }> = [];
  for (const target of targets) {
    const historyPath = join(target.workRoot, 'history.md');
    const existing = await readFile(historyPath, 'utf8').catch(() => '');
    const entry = buildWorkHistoryEntry({
      scopeLabel: target.label,
      conversationId: input.conversationId,
      userPrompt: input.userPrompt,
      assistantText: input.assistantText,
      now: input.now,
    });
    const nextContent = truncateWorkHistoryToCeiling(existing, entry, input.maxBytes);
    await mkdir(dirname(historyPath), { recursive: true });
    await writeFile(historyPath, nextContent, 'utf8');
    results.push({ path: historyPath, bytes: Buffer.byteLength(nextContent, 'utf8') });
  }
  return results;
}
`;

export const LILKA_HOOKS_CONSOLIDATION_HELPER = `import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';
import { parseFrontmatter } from './_frontmatter';
import { type ResolvedMemoryScope, toSlug, withInternalExecution } from './_scopes';
import { isSemanticallyDuplicateText } from './_search';

export type FactClassificationKind = 'DESCARTAR' | 'BEHAVIOR' | 'SKILL' | 'DOMAIN';

export interface ParsedRawFactLine {
  readonly lineIndex: number;
  readonly time: string;
  readonly text: string;
}

export interface ConsolidatedFactDecision {
  readonly classification: FactClassificationKind;
  readonly content?: string;
  readonly replaces?: string;
  readonly skillName?: string;
  readonly entity?: string;
  readonly event?: string;
  readonly axiomTitle?: string;
  readonly globs?: readonly string[];
  readonly triggers?: readonly string[];
  readonly structuralImpact?: boolean;
}

export interface ScopeConsolidationSummary {
  readonly scope: string;
  readonly processed: number;
  readonly discarded: number;
  readonly behavior: number;
  readonly skill: number;
  readonly domain: number;
  readonly checkpoint: string | null;
  readonly briefUpdated: boolean;
}

const CHECKPOINT_RE = /^#\\s*consolidated-until:\\s*(\\d{2}:\\d{2})(?::\\d{2})?\\s*$/i;
const FACT_LINE_RE = /^\\[(\\d{2}:\\d{2})(?::\\d{2})?\\]\\s+(.+)$/;
const AXIOM_RE = /\\[AXI-(\\d+)\\]/g;

export function parsePendingFactLines(source: string): { checkpoint: string | null; pending: ParsedRawFactLine[] } {
  const lines = source.replaceAll('\\r\\n', '\\n').split('\\n');
  let lastCheckpointIndex = -1;
  let lastCheckpointTime: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const match = CHECKPOINT_RE.exec(lines[index].trim());
    if (match) {
      lastCheckpointIndex = index;
      lastCheckpointTime = match[1];
    }
  }

  const pending: ParsedRawFactLine[] = [];
  for (let index = lastCheckpointIndex + 1; index < lines.length; index += 1) {
    const match = FACT_LINE_RE.exec(lines[index].trim());
    if (!match) continue;
    pending.push({ lineIndex: index, time: match[1], text: match[2].trim() });
  }

  return { checkpoint: lastCheckpointTime, pending };
}

export function withCheckpointMarker(source: string, time: string): string {
  const normalized = source.replaceAll('\\r\\n', '\\n');
  const lines = normalized.split('\\n').filter((line) => !CHECKPOINT_RE.test(line.trim()));
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  lines.push(\`# consolidated-until: \${time}\`);
  return \`\${lines.join('\\n')}\\n\`;
}

export function classifyFactDeterministically(factText: string): ConsolidatedFactDecision {
  const trimmed = factText.trim();
  if (trimmed.length < 16 || /^(?:ok|feito|obrigado|valeu|done|thanks)\\b/i.test(trimmed)) {
    return { classification: 'DESCARTAR' };
  }
  if (/\\bskill\\b|\\bprocedimento\\b|\\bpasso a passo\\b|\\bchecklist\\b|\\bvalidar\\b|\\bcomo fazer\\b/i.test(trimmed)) {
    const nameMatch = /skill\\s+([a-z0-9_-]+)/i.exec(trimmed);
    return {
      classification: 'SKILL',
      skillName: toSlug(nameMatch?.[1] ?? trimmed.split(/\\s+/).slice(0, 3).join('-'), 48) || 'learned-workflow',
      content: trimmed,
    };
  }
  if (
    /\\b(?:usuario|user|prefere|estilo|comunicacao|sempre|nunca|nao precisa pedir|evitar|usar\\s+bun|sem comentarios|regras?)\\b/i.test(trimmed) &&
    !/\\b(?:http\\s*\\d{3}|gateway|endpoint|sqs|fila|webhook|pagamento|pedido|fatura|timeout|api)\\b/i.test(trimmed)
  ) {
    return { classification: 'BEHAVIOR', content: trimmed };
  }
  const entityMatch = /\\b(pagamentos?|payments?|pedidos?|orders?|usuarios?|users?|auth|autenticacao|gateway|faturamento|billing|cobranca|checkout)\\b/i.exec(
    trimmed,
  );
  const entity = toSlug(entityMatch?.[1] ?? 'geral', 48) || 'geral';
  const eventMatch = /\\b(criar|create|recusa|decline|timeout|cancelar|cancel|estorno|refund|login|rotacao|sync|webhook|processar)\\b/i.exec(trimmed);
  const event = toSlug(eventMatch?.[1] ?? 'comportamento', 48) || 'comportamento';
  const triggerHits = [...trimmed.matchAll(/(?:GET|POST|PUT|PATCH|DELETE)\\s+\\/[A-Za-z0-9_./:-]+|sqs:[a-z0-9._-]+|[A-Z][A-Z0-9_]{3,}|HTTP\\s*\\d{3}/g)].map(
    (match) => match[0],
  );
  const structuralImpact = /\\b(?:nova entidade|novo evento|invariante|ciclo de vida|fronteira|arquitetura)\\b/i.test(trimmed);
  return {
    classification: 'DOMAIN',
    entity,
    event,
    axiomTitle: trimmed.split(/[:.,]/)[0]?.slice(0, 60).trim() || 'Regra observada',
    content: trimmed,
    triggers: triggerHits,
    structuralImpact,
  };
}

async function classifyFactWithModel(
  ctx: DotAgentsContext<Record<string, unknown>>,
  factText: string,
): Promise<ConsolidatedFactDecision | null> {
  const engine = ctx.supportModel ?? (ctx.model.id !== 'unconfigured' ? ctx.model : undefined);
  if (!engine) return null;
  try {
    const response = await withInternalExecution(() =>
      engine.generateText({
        system: [
          'Classify a single raw memory fact for DotAgents consolidation.',
          'Return strict JSON with keys: classification ("DESCARTAR"|"BEHAVIOR"|"SKILL"|"DOMAIN"), content, replaces (optional), skillName (for SKILL), entity (for DOMAIN), event (for DOMAIN), axiomTitle (for DOMAIN), triggers (string[] optional), globs (string[] optional), structuralImpact (boolean optional).',
          'Use business language for DOMAIN facts (no database table/column names).',
        ].join('\\n'),
        prompt: factText,
        temperature: 0.1,
        maxOutputTokens: 280,
      }),
    );
    const jsonMatch = /\\{[\\s\\S]*\\}/.exec(response.text.trim());
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as Partial<ConsolidatedFactDecision>;
    if (!parsed.classification || !['DESCARTAR', 'BEHAVIOR', 'SKILL', 'DOMAIN'].includes(parsed.classification)) {
      return null;
    }
    return {
      classification: parsed.classification,
      content: typeof parsed.content === 'string' && parsed.content.trim() ? parsed.content.trim() : factText,
      replaces: typeof parsed.replaces === 'string' && parsed.replaces.trim() ? parsed.replaces.trim() : undefined,
      skillName: typeof parsed.skillName === 'string' ? toSlug(parsed.skillName, 48) : undefined,
      entity: typeof parsed.entity === 'string' ? toSlug(parsed.entity, 48) : undefined,
      event: typeof parsed.event === 'string' ? toSlug(parsed.event, 48) : undefined,
      axiomTitle: typeof parsed.axiomTitle === 'string' ? parsed.axiomTitle.trim() : undefined,
      globs: Array.isArray(parsed.globs) ? parsed.globs.filter((item): item is string => typeof item === 'string') : undefined,
      triggers: Array.isArray(parsed.triggers) ? parsed.triggers.filter((item): item is string => typeof item === 'string') : undefined,
      structuralImpact: parsed.structuralImpact === true,
    };
  } catch {
    return null;
  }
}

async function applyBehaviorUpdate(scope: ResolvedMemoryScope, content: string, replaces?: string): Promise<void> {
  const agentsPath = join(scope.agentsRoot, 'agents.md');
  const existing = await readFile(agentsPath, 'utf8').catch(() => '');
  const lines = existing ? existing.replaceAll('\\r\\n', '\\n').split('\\n') : [];
  const filtered = lines.filter((line) => {
    if (replaces && line.toLowerCase().includes(replaces.toLowerCase())) return false;
    return true;
  });
  if (filtered.some((line) => isSemanticallyDuplicateText(content, line))) {
    if (filtered.length !== lines.length) {
      await mkdir(dirname(agentsPath), { recursive: true });
      await writeFile(agentsPath, \`\${filtered.join('\\n').trimEnd()}\\n\`, 'utf8');
    }
    return;
  }
  const body = filtered.join('\\n').trimEnd();
  const heading = '## Regras Aprendidas';
  const hasHeading = filtered.some((line) => line.trim() === heading);
  const next = body
    ? \`\${body}\${hasHeading ? '\\n' : \`\\n\\n\${heading}\\n\`}- \${content}\\n\`
    : \`# Regras do Escopo\\n\\n\${heading}\\n- \${content}\\n\`;
  await mkdir(dirname(agentsPath), { recursive: true });
  await writeFile(agentsPath, next, 'utf8');
}

async function applySkillUpdate(scope: ResolvedMemoryScope, decision: ConsolidatedFactDecision, fallbackText: string): Promise<void> {
  const slug = toSlug(decision.skillName || fallbackText.split(/\\s+/).slice(0, 3).join('-'), 48) || 'learned-skill';
  const skillPath = join(scope.skillsRoot, slug, 'SKILL.md');
  const content = (decision.content ?? fallbackText).trim();
  const existing = await readFile(skillPath, 'utf8').catch(() => null);
  await mkdir(dirname(skillPath), { recursive: true });
  if (existing === null) {
    const globs = decision.globs?.length ? JSON.stringify(decision.globs) : '[]';
    const triggers = decision.triggers?.length ? JSON.stringify(decision.triggers) : '[]';
    const doc = [
      '---',
      \`description: \${JSON.stringify(content.slice(0, 140))}\`,
      \`globs: \${globs}\`,
      \`triggers: \${triggers}\`,
      'requires: []',
      '---',
      '',
      \`# Skill: \${slug}\`,
      '',
      '## Como Avaliar',
      \`- Verificar aplicabilidade quando: \${content}\`,
      '',
      '## Como Fazer',
      \`- \${content}\`,
      '',
      '## Validações',
      '- Confirmar o comportamento esperado com verificação direcionada.',
      '',
      '## Gotchas',
      \`- \${content}\`,
      '',
    ].join('\\n');
    await writeFile(skillPath, doc, 'utf8');
    return;
  }
  const lines = existing.replaceAll('\\r\\n', '\\n').split('\\n');
  const filtered = decision.replaces ? lines.filter((line) => !line.toLowerCase().includes(decision.replaces!.toLowerCase())) : lines;
  if (filtered.some((line) => isSemanticallyDuplicateText(content, line))) return;
  const headingIndex = filtered.findIndex((line) => line.trim() === '## Gotchas');
  if (headingIndex >= 0) {
    filtered.splice(headingIndex + 1, 0, \`- \${content}\`);
  } else {
    filtered.push('', '## Gotchas', \`- \${content}\`);
  }
  await writeFile(skillPath, \`\${filtered.join('\\n').trimEnd()}\\n\`, 'utf8');
}

async function nextAxiomNumber(entityDir: string): Promise<number> {
  const entries = await readdir(entityDir).catch(() => []);
  let maxNumber = 0;
  for (const name of entries) {
    if (!name.endsWith('.md')) continue;
    const raw = await readFile(join(entityDir, name), 'utf8').catch(() => '');
    for (const match of raw.matchAll(AXIOM_RE)) {
      maxNumber = Math.max(maxNumber, Number.parseInt(match[1], 10));
    }
  }
  return maxNumber + 1;
}

async function applyDomainUpdate(scope: ResolvedMemoryScope, decision: ConsolidatedFactDecision, fallbackText: string): Promise<void> {
  const entitySlug = toSlug(decision.entity || 'geral', 48) || 'geral';
  const eventSlug = toSlug(decision.event || 'comportamento', 48) || 'comportamento';
  const entityDir = join(scope.domainsRoot, entitySlug);
  const overviewPath = join(entityDir, 'overview.md');
  const eventPath = join(entityDir, \`\${eventSlug}.md\`);
  const content = (decision.content ?? fallbackText).trim();
  const title = decision.axiomTitle?.trim() || 'Regra de negócio';

  await mkdir(entityDir, { recursive: true });
  const existingEvent = await readFile(eventPath, 'utf8').catch(() => null);
  const existingOverview = await readFile(overviewPath, 'utf8').catch(() => null);
  const isNewEvent = existingEvent === null;

  if (existingEvent === null) {
    const axiomId = \`AXI-\${String(await nextAxiomNumber(entityDir)).padStart(2, '0')}\`;
    const globs = decision.globs?.length ? JSON.stringify(decision.globs) : '[]';
    const triggers = decision.triggers?.length ? JSON.stringify(decision.triggers) : '[]';
    const eventDoc = [
      '---',
      \`globs: \${globs}\`,
      \`triggers: \${triggers}\`,
      '---',
      '',
      \`# Evento: \${eventSlug}\`,
      '',
      '## O que é e Gatilho',
      \`Evento do domínio \${entitySlug} relacionado a \${eventSlug}.\`,
      '',
      '## Fluxo e Conexões',
      \`- **Entidades envolvidas:** \${entitySlug}\`,
      '- **Pré-condições:** A detalhar conforme descobertas do domínio.',
      \`- **Efeitos:** \${content}\`,
      '- **Unicidade:** Preservada pelo fluxo do domínio.',
      '',
      '## Integrações e Limites',
      \`- \${content}\`,
      '',
      '## Axiomas',
      \`- **[\${axiomId}] \${title}:** \${content}\`,
      '',
    ].join('\\n');
    await writeFile(eventPath, eventDoc, 'utf8');
  } else {
    const lines = existingEvent.replaceAll('\\r\\n', '\\n').split('\\n');
    const filtered = decision.replaces ? lines.filter((line) => !line.toLowerCase().includes(decision.replaces!.toLowerCase())) : lines;
    if (!filtered.some((line) => isSemanticallyDuplicateText(content, line))) {
      const axiomId = \`AXI-\${String(await nextAxiomNumber(entityDir)).padStart(2, '0')}\`;
      const axiomLine = \`- **[\${axiomId}] \${title}:** \${content}\`;
      const axiomsIndex = filtered.findIndex((line) => line.trim() === '## Axiomas');
      if (axiomsIndex >= 0) {
        filtered.push(axiomLine);
      } else {
        filtered.push('', '## Axiomas', axiomLine);
      }
      await writeFile(eventPath, \`\${filtered.join('\\n').trimEnd()}\\n\`, 'utf8');
    } else if (filtered.length !== lines.length) {
      await writeFile(eventPath, \`\${filtered.join('\\n').trimEnd()}\\n\`, 'utf8');
    }
  }

  const shouldUpdateOverview = existingOverview === null || isNewEvent || decision.structuralImpact === true;
  if (!shouldUpdateOverview) return;

  if (existingOverview === null) {
    const globs = decision.globs?.length ? JSON.stringify(decision.globs) : '[]';
    const overviewDoc = [
      '---',
      \`globs: \${globs}\`,
      '---',
      '',
      \`# Domínio: \${entitySlug}\`,
      '',
      '## Modelagem Entity-Event e Invariantes',
      \`- Entidade de negócio \${entitySlug} e seus eventos principais.\`,
      '',
      '## Índice de Eventos',
      '- \`' + eventSlug + '.md\`: ' + content.slice(0, 140),
      '',
    ].join('\\n');
    await writeFile(overviewPath, overviewDoc, 'utf8');
    return;
  }

  const eventRef = '\`' + eventSlug + '.md\`';
  if (!existingOverview.includes(eventRef)) {
    const lines = existingOverview.replaceAll('\\r\\n', '\\n').split('\\n');
    const indexHeading = lines.findIndex((line) => line.trim() === '## Índice de Eventos');
    const entry = \`- \${eventRef}: \${content.slice(0, 140)}\`;
    if (indexHeading >= 0) {
      lines.push(entry);
    } else {
      lines.push('', '## Índice de Eventos', entry);
    }
    await writeFile(overviewPath, \`\${lines.join('\\n').trimEnd()}\\n\`, 'utf8');
  }
}

export async function regenerateBrief(scope: ResolvedMemoryScope): Promise<void> {
  const agentsRaw = await readFile(join(scope.agentsRoot, 'agents.md'), 'utf8').catch(() => '');
  const domainsOverviewRaw = await readFile(join(scope.domainsRoot, 'overview.md'), 'utf8').catch(() => '');
  const entityEntries = await readdir(scope.domainsRoot, { withFileTypes: true }).catch(() => []);
  const workHistoryRaw = await readFile(join(scope.workRoot, 'history.md'), 'utf8').catch(() => '');

  const ruleBullets = agentsRaw
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .slice(-5);

  const entityHighlights: string[] = [];
  const frequentPointers: string[] = [];
  for (const entry of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const entityDir = join(scope.domainsRoot, entry.name);
    const files = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md') && name !== 'overview.md').sort();
    entityHighlights.push(\`- **\${entry.name}:** \${files.length} evento(s) mapeado(s).\`);
    if (files.length >= 2) {
      frequentPointers.push('- \`memory/domains/' + entry.name + '/overview.md\`');
    }
  }

  const recentWork = workHistoryRaw
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('## '))
    .slice(-3)
    .map((line) => \`- \${line.slice(3)}\`);

  const summaryLines = [
    \`# BRIEF (\${scope.label})\`,
    '',
    ...(domainsOverviewRaw.trim()
      ? [
          '## Visão Geral',
          domainsOverviewRaw
            .split(/\\r?\\n/)
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith('#'))
            .slice(0, 3)
            .join(' '),
          '',
        ]
      : []),
    ...(ruleBullets.length > 0 ? ['## Diretrizes Ativas', ...ruleBullets, ''] : []),
    ...(entityHighlights.length > 0 ? ['## Domínios', ...entityHighlights, ''] : []),
    ...(recentWork.length > 0 ? ['## Trabalho Recente', ...recentWork, ''] : []),
    ...(frequentPointers.length > 0 ? ['## Apontamentos Recorrentes', ...frequentPointers, ''] : []),
  ];

  const briefPath = join(scope.memoryRoot, 'BRIEF.md');
  await mkdir(dirname(briefPath), { recursive: true });
  await writeFile(briefPath, \`\${summaryLines.join('\\n').trimEnd()}\\n\`, 'utf8');
}

export async function consolidateScopeFacts(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scope: ResolvedMemoryScope,
): Promise<ScopeConsolidationSummary> {
  const entries = (await readdir(scope.factsRoot).catch(() => []))
    .filter((name) => name.endsWith('.txt'))
    .sort();

  let processed = 0;
  let discarded = 0;
  let behavior = 0;
  let skill = 0;
  let domain = 0;
  let lastCheckpoint: string | null = null;

  for (const fileName of entries) {
    const filePath = join(scope.factsRoot, fileName);
    const source = await readFile(filePath, 'utf8').catch(() => '');
    const { pending } = parsePendingFactLines(source);
    if (pending.length === 0) continue;

    let fileLastTime: string | null = null;
    for (const fact of pending) {
      const decision = (await classifyFactWithModel(ctx, fact.text)) ?? classifyFactDeterministically(fact.text);
      processed += 1;
      fileLastTime = fact.time;
      if (decision.classification === 'DESCARTAR') {
        discarded += 1;
      } else if (decision.classification === 'BEHAVIOR') {
        await applyBehaviorUpdate(scope, decision.content ?? fact.text, decision.replaces);
        behavior += 1;
      } else if (decision.classification === 'SKILL') {
        await applySkillUpdate(scope, decision, fact.text);
        skill += 1;
      } else if (decision.classification === 'DOMAIN') {
        await applyDomainUpdate(scope, decision, fact.text);
        domain += 1;
      }
    }

    if (fileLastTime) {
      await writeFile(filePath, withCheckpointMarker(source, fileLastTime), 'utf8');
      lastCheckpoint = fileLastTime;
    }
  }

  let briefUpdated = false;
  if (processed > 0) {
    await regenerateBrief(scope);
    briefUpdated = true;
  }

  return {
    scope: scope.label,
    processed,
    discarded,
    behavior,
    skill,
    domain,
    checkpoint: lastCheckpoint,
    briefUpdated,
  };
}

export async function collectActiveSkillCatalog(scopes: readonly ResolvedMemoryScope[]): Promise<Array<{ name: string; description: string; scope: string }>> {
  const catalog: Array<{ name: string; description: string; scope: string }> = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    const entries = await readdir(scope.skillsRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || seen.has(entry.name)) continue;
      const raw = await readFile(join(scope.skillsRoot, entry.name, 'SKILL.md'), 'utf8').catch(() => null);
      if (!raw) continue;
      const parsed = parseFrontmatter(raw);
      seen.add(entry.name);
      catalog.push({
        name: entry.name,
        description: parsed.description || 'Skill ativa no escopo.',
        scope: scope.label,
      });
    }
  }
  return catalog;
}
`;

export const LILKA_HOOKS_IMPORT_MEMORY_HELPER = `import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseFrontmatter } from './_frontmatter';
import { resolveCanonicalMemoryRoot, toSlug } from './_scopes';
import { isSemanticallyDuplicateText } from './_search';

export interface ImportedExternalMemoryReport {
  readonly targetAgentsRoot: string;
  readonly importedFiles: string[];
  readonly updatedAgentsMd: boolean;
  readonly updatedBriefMd: boolean;
  readonly workFiles: string[];
  readonly skippedDuplicates: number;
}

const RULE_FILE_CANDIDATES = [
  'CLAUDE.md',
  '.claude/CLAUDE.md',
  'AGENTS.md',
  'AGENTS.override.md',
  'GEMINI.md',
  '.github/copilot-instructions.md',
] as const;

const AGENT_MEMORY_DIRS = ['.claude/memory', '.cursor/memory', '.codex/memory', '.windsurf/memory'] as const;

async function collectCursorRules(workspaceRoot: string): Promise<string[]> {
  const rulesDir = join(workspaceRoot, '.cursor', 'rules');
  const entries = await readdir(rulesDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && /\\.(?:mdc|md)$/i.test(entry.name))
    .map((entry) => join(rulesDir, entry.name))
    .sort();
}

async function collectAgentMemoryFiles(workspaceRoot: string): Promise<string[]> {
  const collected: string[] = [];
  for (const relDir of AGENT_MEMORY_DIRS) {
    const dir = join(workspaceRoot, relDir);
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile() && /\\.(?:md|txt)$/i.test(entry.name)) {
        collected.push(join(dir, entry.name));
      }
    }
  }
  return collected;
}

function extractRuleLines(markdownBody: string): string[] {
  return markdownBody
    .replaceAll('\\r\\n', '\\n')
    .split('\\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 12 && !line.startsWith('#') && !line.startsWith('\`\`\`'))
    .map((line) => line.replace(/^[-*]\\s*/, '').trim())
    .filter(Boolean);
}

export async function importExternalMemoriesIntoScope(input: {
  workspaceRoot: string;
  targetAgentsRoot: string;
}): Promise<ImportedExternalMemoryReport> {
  const workspaceRoot = resolve(input.workspaceRoot);
  const targetAgentsRoot = resolve(input.targetAgentsRoot);
  const memoryRoot = await resolveCanonicalMemoryRoot(targetAgentsRoot);
  const workRoot = join(memoryRoot, 'work');

  const ruleSources: string[] = [];
  for (const rel of RULE_FILE_CANDIDATES) {
    const candidate = join(workspaceRoot, rel);
    const raw = await readFile(candidate, 'utf8').catch(() => null);
    if (raw && raw.trim()) ruleSources.push(candidate);
  }
  ruleSources.push(...(await collectCursorRules(workspaceRoot)));

  const externalMemoryFiles = await collectAgentMemoryFiles(workspaceRoot);
  const importedFiles: string[] = [];
  const summaryBullets: string[] = [];
  const extractedRules: string[] = [];

  for (const sourcePath of ruleSources) {
    const raw = await readFile(sourcePath, 'utf8').catch(() => null);
    if (!raw || !raw.trim()) continue;
    const rel = relative(workspaceRoot, sourcePath).replaceAll('\\\\', '/');
    importedFiles.push(rel);
    const parsed = parseFrontmatter(raw);
    const body = parsed.body || raw.trim();
    const lines = extractRuleLines(body);
    if (parsed.description) {
      summaryBullets.push(\`- \${rel}: \${parsed.description}\`);
    } else if (lines[0]) {
      summaryBullets.push(\`- \${rel}: \${lines[0].slice(0, 140)}\`);
    }
    extractedRules.push(...lines);
  }

  const agentsMdPath = join(targetAgentsRoot, 'agents.md');
  const existingAgents = await readFile(agentsMdPath, 'utf8').catch(() => '');
  const existingAgentLines = existingAgents.split(/\\r?\\n/).filter((line) => line.trim());
  const addedRules: string[] = [];
  let skippedDuplicates = 0;

  for (const rule of extractedRules) {
    const duplicatedInExisting = existingAgentLines.some((line) => isSemanticallyDuplicateText(rule, line));
    const duplicatedInBatch = addedRules.some((line) => isSemanticallyDuplicateText(rule, line));
    if (duplicatedInExisting || duplicatedInBatch) {
      skippedDuplicates += 1;
      continue;
    }
    addedRules.push(rule);
  }

  let updatedAgentsMd = false;
  if (addedRules.length > 0) {
    const heading = '## Regras Importadas';
    const hasHeading = existingAgentLines.some((line) => line.trim() === heading);
    const prefix = existingAgents.trimEnd();
    const nextAgents = prefix
      ? \`\${prefix}\${hasHeading ? '\\n' : \`\\n\\n\${heading}\\n\`}\${addedRules.map((rule) => \`- \${rule}\`).join('\\n')}\\n\`
      : \`# Regras do Escopo\\n\\n\${heading}\\n\${addedRules.map((rule) => \`- \${rule}\`).join('\\n')}\\n\`;
    await mkdir(dirname(agentsMdPath), { recursive: true });
    await writeFile(agentsMdPath, nextAgents, 'utf8');
    updatedAgentsMd = true;
  }

  const workFiles: string[] = [];
  for (const memoryFile of externalMemoryFiles) {
    const raw = await readFile(memoryFile, 'utf8').catch(() => null);
    if (!raw || !raw.trim()) continue;
    const rel = relative(workspaceRoot, memoryFile).replaceAll('\\\\', '/');
    importedFiles.push(rel);
    const slug = toSlug(rel.replace(/\\.[^.]+$/, ''), 64) || toSlug(basename(memoryFile), 48) || 'external-memory';
    const destPath = join(workRoot, \`imported-\${slug}.md\`);
    const content = \`# Memória Importada (\${rel})\\n\\n\${raw.trim()}\\n\`;
    const previous = await readFile(destPath, 'utf8').catch(() => null);
    if (previous === content) {
      skippedDuplicates += 1;
      continue;
    }
    await mkdir(dirname(destPath), { recursive: true });
    await writeFile(destPath, content, 'utf8');
    workFiles.push(destPath);
  }

  for (const sourcePath of ruleSources) {
    if (!sourcePath.includes('.cursor/rules') && !sourcePath.includes('.claude')) continue;
    const raw = await readFile(sourcePath, 'utf8').catch(() => null);
    if (!raw || !raw.trim()) continue;
    const rel = relative(workspaceRoot, sourcePath).replaceAll('\\\\', '/');
    const slug = toSlug(rel.replace(/\\.[^.]+$/, ''), 64) || 'external-agent';
    const destPath = join(workRoot, \`imported-\${slug}.md\`);
    const content = \`# Contexto Importado (\${rel})\\n\\n\${raw.trim()}\\n\`;
    const previous = await readFile(destPath, 'utf8').catch(() => null);
    if (previous === content) continue;
    await mkdir(dirname(destPath), { recursive: true });
    await writeFile(destPath, content, 'utf8');
    workFiles.push(destPath);
  }

  let updatedBriefMd = false;
  if (summaryBullets.length > 0 || workFiles.length > 0) {
    const briefPath = join(memoryRoot, 'BRIEF.md');
    const existingBrief = await readFile(briefPath, 'utf8').catch(() => '');
    const existingLines = existingBrief.split(/\\r?\\n/);
    const newBullets = summaryBullets.filter((bullet) => !existingLines.some((line) => isSemanticallyDuplicateText(bullet, line)));
    if (newBullets.length > 0 || !existingBrief.trim()) {
      const heading = '## Contexto Importado';
      const hasHeading = existingLines.some((line) => line.trim() === heading);
      const base = existingBrief.trimEnd();
      const bulletsToWrite = newBullets.length > 0 ? newBullets : [\`- Fontes importadas: \${importedFiles.join(', ')}\`];
      const nextBrief = base
        ? \`\${base}\${hasHeading ? '\\n' : \`\\n\\n\${heading}\\n\`}\${bulletsToWrite.join('\\n')}\\n\`
        : \`# BRIEF\\n\\n\${heading}\\n\${bulletsToWrite.join('\\n')}\\n\`;
      await mkdir(dirname(briefPath), { recursive: true });
      await writeFile(briefPath, nextBrief, 'utf8');
      updatedBriefMd = true;
    }
  }

  return {
    targetAgentsRoot,
    importedFiles,
    updatedAgentsMd,
    updatedBriefMd,
    workFiles,
    skippedDuplicates,
  };
}
`;
