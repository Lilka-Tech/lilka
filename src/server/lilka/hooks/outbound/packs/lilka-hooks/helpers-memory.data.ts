export const LILKA_HOOKS_FACTS_HELPER = `import { access, mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';
import { buildExtractorUserPrompt, EXTRACTOR_SYSTEM_PROMPT } from './_prompts';
import {
  ensureScopeLayout,
  factFilePathForScope,
  formatDateStamp,
  formatTimeStamp,
  type MemoryScopeKind,
  type ResolvedMemoryScope,
  resolveUserFirstName,
  withFileLock,
  withInternalContext,
  writeFileAtomically,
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

export interface ParsedRawFactLine {
  readonly lineIndex: number;
  readonly time: string;
  readonly text: string;
}

export interface PendingFactsSnapshot {
  readonly checkpoint: string | null;
  readonly checkpointIndex: number;
  readonly pending: readonly ParsedRawFactLine[];
}

export const CHECKPOINT_COMMENT_RE = /^<!--\\s*(?:dotagents:)?consolidated-until:\\s*(\\d{2}:\\d{2}(?::\\d{2})?)\\s*-->$/i;
export const FACT_LINE_RE = /^(?:-\\s*)?\\[(\\d{2}:\\d{2}(?::\\d{2})?)\\]\\s+(.+)$/;

const SECRET_LEAK_RE =
  /(?:\\bsk-[A-Za-z0-9_-]{16,}\\b|\\bgh[pousr]_[A-Za-z0-9]{20,}\\b|\\bAKIA[0-9A-Z]{16}\\b|-----BEGIN\\s+(?:RSA\\s+|EC\\s+|OPENSSH\\s+)?PRIVATE\\s+KEY-----|\\bBearer\\s+[A-Za-z0-9._-]{20,}\\b|(?:API_KEY|SECRET|PASSWORD|TOKEN)\\s*=\\s*["']?[^\\s"']{8,})/i;

const USER_PREFERENCE_HINT =
  /\\b(?:prefere|preferencia|estilo|tom|portugues|ingles|idioma|nao precisa pedir|sem pedir permissao|conciso|objetivo|direto|always ask|never ask|prefer|style|tone|response format|communication)\\b/i;

const SIGNAL_HINT =
  /\\b(?:porque|because|motivo|decidiu|definiu|descoberto|descoberta|passou a|alterado|aumentado|reduzido|regra|sempre|nunca|evitar|timeout|http\\s*\\d{3}|erro|falha|contrato|workaround|invariante|prefer|must|never|always|discovered|changed from|increased|decreased)\\b/i;

export function containsSecretMaterial(text: string): boolean {
  return SECRET_LEAK_RE.test(text);
}

export function parsePendingFactLines(source: string): PendingFactsSnapshot {
  const lines = source.replaceAll('\\r\\n', '\\n').split('\\n');
  let checkpointIndex = -1;
  let checkpoint: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const match = CHECKPOINT_COMMENT_RE.exec(lines[index].trim());
    if (match) {
      checkpointIndex = index;
      checkpoint = match[1];
    }
  }

  const pending: ParsedRawFactLine[] = [];
  for (let index = checkpointIndex + 1; index < lines.length; index += 1) {
    const match = FACT_LINE_RE.exec(lines[index].trim());
    if (!match) continue;
    pending.push({ lineIndex: index, time: match[1], text: match[2].trim() });
  }

  return { checkpoint, checkpointIndex, pending };
}

export function formatFactLine(text: string, now = new Date()): string {
  const cleaned = text
    .replace(/^(?:-\\s*)?\\[\\d{2}:\\d{2}(?::\\d{2})?\\]\\s*/, '')
    .replace(/\\s+/g, ' ')
    .trim();
  return \`- [\${formatTimeStamp(now)}] \${cleaned}\`;
}

async function existingPaths(paths: readonly string[]): Promise<string[]> {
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
  if (containsSecretMaterial(candidateText)) return true;
  const normalized = normalizeForComparison(candidateText);
  if (!normalized || normalized.length < 12) return true;

  const searchDirs = await existingPaths(scopes.flatMap((scope) => [scope.factsRoot, scope.memoryRoot, scope.skillsRoot]));
  const singleFiles = await existingPaths(scopes.map((scope) => scope.agentsMdPath));
  const rgTargets = [...searchDirs, ...singleFiles];

  if (rgTargets.length > 0) {
    const exactHit = await searchFixedTextWithRipgrepAsync(rgTargets, candidateText.trim());
    if (exactHit && exactHit.length > 0) return true;
  }

  const corpus = await readAllIndexedCorpusLines(searchDirs, singleFiles);
  for (const entry of corpus) {
    if (isSemanticallyDuplicateText(candidateText, entry.line)) {
      return true;
    }
  }
  return false;
}

export function selectExclusiveScope(requestedScope: MemoryScopeKind, scopes: readonly ResolvedMemoryScope[]): ResolvedMemoryScope | null {
  const exact = scopes.find((entry) => entry.scope === requestedScope);
  if (exact) return exact;
  if (requestedScope === 'subproject') {
    return scopes.find((entry) => entry.scope === 'project') ?? scopes.find((entry) => entry.scope === 'user') ?? null;
  }
  return scopes[0] ?? null;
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
    if (containsSecretMaterial(sentence)) continue;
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
  const availableScopes = [
    ...(input.hasSubproject ? ['subproject'] : []),
    ...(input.hasProject ? ['project'] : []),
    'user',
  ];
  const prompt = buildExtractorUserPrompt({
    userPrompt: input.userPrompt,
    assistantText: input.assistantText,
    toolSummary: input.toolSummary,
    availableScopes,
  });
  if (!prompt.trim()) return [];

  try {
    const response = await withInternalContext(() =>
      engine.generateText({
        system: EXTRACTOR_SYSTEM_PROMPT,
        prompt,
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
      const factText = match[2].trim();
      if (factText.length < 16 || containsSecretMaterial(factText)) continue;
      const rawScope = match[1].toLowerCase() as MemoryScopeKind;
      const resolvedScope: MemoryScopeKind =
        rawScope === 'subproject' && !input.hasSubproject
          ? input.hasProject
            ? 'project'
            : 'user'
          : rawScope === 'project' && !input.hasProject
            ? 'user'
            : rawScope;
      facts.push({ scope: resolvedScope, text: factText });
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
    if (containsSecretMaterial(candidate.text)) continue;
    if (batchSeen.some((previous) => isSemanticallyDuplicateText(candidate.text, previous))) continue;
    if (await isFactDuplicated(candidate.text, scopes)) continue;
    const targetScope = selectExclusiveScope(candidate.scope, scopes);
    if (!targetScope) continue;

    await ensureScopeLayout(targetScope);
    const filePath = factFilePathForScope(targetScope, userFirstName, now);
    const line = formatFactLine(candidate.text, now);
    const dateStamp = formatDateStamp(now);

    await withFileLock(filePath, async () => {
      await mkdir(targetScope.factsRoot, { recursive: true });
      const existing = await readFile(filePath, 'utf8').catch(() => '');
      const existingLines = existing.split(/\\r?\\n/);
      if (existingLines.some((existingLine) => isSemanticallyDuplicateText(candidate.text, existingLine))) {
        return;
      }
      const trimmed = existing.trimEnd();
      const next = trimmed ? \`\${trimmed}\\n\${line}\\n\` : \`# Facts \${dateStamp}\\n\\n\${line}\\n\`;
      await writeFileAtomically(filePath, next);
      batchSeen.push(candidate.text);
      written.push({ path: filePath, line, scope: targetScope.scope });
    });
  }

  return written;
}

function daysBetweenDateStamps(fileDate: string, todayDate: string): number | null {
  const parsedFile = Date.parse(\`\${fileDate}T00:00:00Z\`);
  const parsedToday = Date.parse(\`\${todayDate}T00:00:00Z\`);
  if (!Number.isFinite(parsedFile) || !Number.isFinite(parsedToday)) return null;
  return Math.floor((parsedToday - parsedFile) / 86_400_000);
}

export async function advanceCheckpointAndPrune(
  filePath: string,
  consolidatedFacts: readonly ParsedRawFactLine[],
  options: {
    autoPruneConsolidated: boolean;
    retentionDays: number;
    now?: Date;
  },
): Promise<{ checkpoint: string; prunedLines: number; deletedFile: boolean }> {
  const lastFact = consolidatedFacts.at(-1);
  if (!lastFact) return { checkpoint: '', prunedLines: 0, deletedFile: false };
  const checkpointTime = lastFact.time;
  const marker = \`<!-- consolidated-until: \${checkpointTime} -->\`;
  const processedKeys = new Set(consolidatedFacts.map((fact) => \`\${fact.time}\\0\${fact.text}\`));
  const now = options.now ?? new Date();

  return withFileLock(filePath, async () => {
    const current = await readFile(filePath, 'utf8').catch(() => '');
    const lines = current.replaceAll('\\r\\n', '\\n').split('\\n');

    let prevCheckpointIndex = -1;
    for (let index = 0; index < lines.length; index += 1) {
      if (CHECKPOINT_COMMENT_RE.test(lines[index].trim())) {
        prevCheckpointIndex = index;
      }
    }

    const headerLines: string[] = [];
    const consolidatedBucket: string[] = [];
    const unconsolidatedBucket: string[] = [];

    for (let index = 0; index < lines.length; index += 1) {
      const trimmed = lines[index].trim();
      if (!trimmed) continue;
      if (CHECKPOINT_COMMENT_RE.test(trimmed)) continue;
      if (trimmed.startsWith('# ')) {
        if (headerLines.length === 0) headerLines.push(lines[index]);
        continue;
      }
      const match = FACT_LINE_RE.exec(trimmed);
      if (!match) {
        if (index > prevCheckpointIndex) unconsolidatedBucket.push(lines[index]);
        continue;
      }
      const key = \`\${match[1]}\\0\${match[2].trim()}\`;
      if (index <= prevCheckpointIndex || processedKeys.has(key)) {
        consolidatedBucket.push(lines[index]);
      } else {
        unconsolidatedBucket.push(lines[index]);
      }
    }

    const prunedLines = options.autoPruneConsolidated ? consolidatedBucket.length : 0;

    if (options.autoPruneConsolidated && unconsolidatedBucket.length === 0) {
      const dateMatch = /^(\\d{4}-\\d{2}-\\d{2})/.exec(basename(filePath));
      if (dateMatch) {
        const ageDays = daysBetweenDateStamps(dateMatch[1], formatDateStamp(now));
        if (ageDays !== null && ageDays >= Math.max(1, options.retentionDays)) {
          await unlink(filePath).catch(() => undefined);
          return { checkpoint: checkpointTime, prunedLines, deletedFile: true };
        }
      }
    }

    const outputParts: string[] = [];
    if (headerLines.length > 0) {
      outputParts.push(...headerLines, '');
    }
    if (!options.autoPruneConsolidated && consolidatedBucket.length > 0) {
      outputParts.push(...consolidatedBucket);
    }
    outputParts.push(marker);
    if (unconsolidatedBucket.length > 0) {
      outputParts.push(...unconsolidatedBucket);
    }

    await writeFileAtomically(filePath, \`\${outputParts.join('\\n').trimEnd()}\\n\`);
    return { checkpoint: checkpointTime, prunedLines, deletedFile: false };
  });
}

export async function listFactFiles(factsRoot: string): Promise<string[]> {
  const entries = await readdir(factsRoot).catch(() => []);
  return entries.filter((name) => name.endsWith('.md')).sort();
}
`;

export const LILKA_HOOKS_WORK_MEMORY_HELPER = `import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';
import { buildWorkConsolidatorPrompt, WORK_CONSOLIDATOR_SYSTEM_PROMPT } from './_prompts';
import {
  ensureScopeLayout,
  formatDateStamp,
  formatTimeStamp,
  getSessionKey,
  type ResolvedMemoryScope,
  toSlug,
  withFileLock,
  withInternalContext,
  writeFileAtomically,
} from './_scopes';

interface WorkSessionRecord {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly updatedAt: string;
}

interface ParsedWorkSynthesis {
  readonly title: string;
  readonly summary: string;
  readonly objective: string;
  readonly decisions: readonly string[];
  readonly outcomes: readonly string[];
  readonly nextSteps: readonly string[];
}

const MAX_OVERVIEW_ENTRIES = 25;
const WORK_SESSION_SLUGS_SYMBOL = Symbol.for('lilka.hooks.dotagents.workSessionSlugs');

function getSessionSlugMap(): Map<string, string> {
  const holder = globalThis as Record<symbol, Map<string, string> | undefined>;
  let map = holder[WORK_SESSION_SLUGS_SYMBOL];
  if (!map) {
    map = new Map<string, string>();
    holder[WORK_SESSION_SLUGS_SYMBOL] = map;
  }
  return map;
}

function firstNonEmptyLine(text: string): string {
  return (
    text
      .split(/\\r?\\n/)
      .map((line) => line.replace(/^[#>*\\-\\s]+/, '').trim())
      .find(Boolean) ?? ''
  );
}

function deterministicWorkSynthesis(input: {
  userPrompt?: string;
  assistantText?: string;
  toolSummary?: string;
}): ParsedWorkSynthesis {
  const objectiveLine = firstNonEmptyLine(input.userPrompt || input.assistantText || 'Sessão de trabalho').slice(0, 140);
  const outcomeLine = firstNonEmptyLine(input.assistantText || input.toolSummary || '').slice(0, 200);
  const titleWords = objectiveLine.split(/\\s+/).slice(0, 7).join(' ');
  return {
    title: titleWords || 'Trabalho da sessão',
    summary: (outcomeLine && outcomeLine !== objectiveLine ? \`\${objectiveLine} — \${outcomeLine}\` : objectiveLine).slice(0, 160),
    objective: objectiveLine,
    decisions: [],
    outcomes: outcomeLine ? [outcomeLine] : [],
    nextSteps: [],
  };
}

async function synthesizeWorkWithModel(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scope: ResolvedMemoryScope,
  existingNote: string,
  input: { userPrompt?: string; assistantText?: string; toolSummary?: string },
): Promise<ParsedWorkSynthesis | null> {
  const engine = ctx.supportModel ?? (ctx.model.id !== 'unconfigured' ? ctx.model : undefined);
  if (!engine) return null;
  try {
    const response = await withInternalContext(() =>
      engine.generateText({
        system: WORK_CONSOLIDATOR_SYSTEM_PROMPT,
        prompt: buildWorkConsolidatorPrompt({
          scopeLabel: scope.label,
          existingNote,
          userPrompt: input.userPrompt,
          assistantText: input.assistantText,
          toolSummary: input.toolSummary,
        }),
        temperature: 0.1,
        maxOutputTokens: 380,
      }),
    );
    const jsonMatch = /\\{[\\s\\S]*\\}/.exec(response.text.trim());
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as Partial<ParsedWorkSynthesis>;
    if (!parsed.title || !parsed.summary) return null;
    const toStrings = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim()) : [];
    return {
      title: String(parsed.title).trim().slice(0, 80),
      summary: String(parsed.summary).trim().slice(0, 180),
      objective: typeof parsed.objective === 'string' && parsed.objective.trim() ? parsed.objective.trim() : String(parsed.title).trim(),
      decisions: toStrings(parsed.decisions),
      outcomes: toStrings(parsed.outcomes),
      nextSteps: toStrings(parsed.nextSteps),
    };
  } catch {
    return null;
  }
}

function mergeBullets(existing: readonly string[], additions: readonly string[], maxItems = 12): string[] {
  const merged = [...existing];
  for (const item of additions) {
    const normalized = item.toLowerCase().trim();
    if (!normalized) continue;
    if (merged.some((prev) => prev.toLowerCase().trim() === normalized)) continue;
    merged.push(item.trim());
  }
  return merged.slice(-maxItems);
}

function parseExistingWorkSection(source: string, heading: string): string[] {
  const lines = source.replaceAll('\\r\\n', '\\n').split('\\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) return [];
  const items: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed.startsWith('## ')) break;
    if (trimmed.startsWith('- ')) items.push(trimmed.slice(2).trim());
  }
  return items;
}

function renderWorkSessionNote(input: {
  title: string;
  sessionKey: string;
  scopeLabel: string;
  dateStamp: string;
  timeStamp: string;
  objective: string;
  decisions: readonly string[];
  outcomes: readonly string[];
  nextSteps: readonly string[];
}): string {
  const lines = [
    \`# \${input.title}\`,
    '',
    \`- **Data:** \${input.dateStamp} \${input.timeStamp}\`,
    \`- **Escopo:** \${input.scopeLabel}\`,
    \`- **Sessão:** \${input.sessionKey}\`,
    '',
    '## Objetivo',
    input.objective,
    '',
    ...(input.decisions.length > 0 ? ['## Decisões e Achados', ...input.decisions.map((item) => \`- \${item}\`), ''] : []),
    ...(input.outcomes.length > 0 ? ['## Resultados Consolidados', ...input.outcomes.map((item) => \`- \${item}\`), ''] : []),
    ...(input.nextSteps.length > 0 ? ['## Próximos Passos', ...input.nextSteps.map((item) => \`- \${item}\`), ''] : []),
  ];
  return \`\${lines.join('\\n').trimEnd()}\\n\`;
}

export async function refreshWorkOverview(scope: ResolvedMemoryScope, updatedRecord: WorkSessionRecord): Promise<void> {
  await withFileLock(scope.workOverviewPath, async () => {
    const existing = await readFile(scope.workOverviewPath, 'utf8').catch(() => '');
    const entries = new Map<string, WorkSessionRecord>();
    const entryRe = /^-\\s+\\*\\*(\\d{4}-\\d{2}-\\d{2})\\s+·\\s+([^*]+)\\*\\*\\s+\\(\`([^)]+)\`\\):\\s*(.+)$/;

    for (const rawLine of existing.replaceAll('\\r\\n', '\\n').split('\\n')) {
      const match = entryRe.exec(rawLine.trim());
      if (!match) continue;
      const slug = match[3].replace(/\\.md$/i, '');
      entries.set(slug, {
        slug,
        title: match[2].trim(),
        summary: match[4].trim(),
        updatedAt: match[1],
      });
    }

    entries.delete(updatedRecord.slug);
    const ordered = [updatedRecord, ...entries.values()].slice(0, MAX_OVERVIEW_ENTRIES);
    const lines = [
      \`# Memória de Trabalho (\${scope.label})\`,
      '',
      'Resumo consolidado das sessões recentes. Consulte cada arquivo em \`memories/work/\` para detalhes.',
      '',
      ...ordered.map((item) => '- **' + item.updatedAt + ' · ' + item.title + '** (\`' + item.slug + '.md\`): ' + item.summary),
      '',
    ];
    await writeFileAtomically(scope.workOverviewPath, lines.join('\\n'));
  });
}

async function resolveSessionWorkSlug(scope: ResolvedMemoryScope, sessionKey: string, titleHint: string, now: Date): Promise<string> {
  const mapKey = \`\${scope.agentsRoot}\\0\${sessionKey}\`;
  const cache = getSessionSlugMap();
  const cached = cache.get(mapKey);
  if (cached) return cached;

  const existingFiles = (await readdir(scope.workRoot).catch(() => [])).filter((name) => name.endsWith('.md') && name !== 'overview.md');
  for (const fileName of existingFiles) {
    const raw = await readFile(join(scope.workRoot, fileName), 'utf8').catch(() => '');
    if (raw.includes(\`- **Sessão:** \${sessionKey}\`)) {
      const slug = fileName.replace(/\\.md$/i, '');
      cache.set(mapKey, slug);
      return slug;
    }
  }

  const dateStamp = formatDateStamp(now);
  const titleSlug = toSlug(titleHint, 48) || toSlug(sessionKey, 32) || 'sessao';
  const slug = \`\${dateStamp}-\${titleSlug}\`;
  cache.set(mapKey, slug);
  return slug;
}

export async function updateSessionWorkMemory(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scopes: readonly ResolvedMemoryScope[],
  input: {
    userPrompt?: string;
    assistantText?: string;
    toolSummary?: string;
    now?: Date;
  },
): Promise<{ path: string; overviewPath: string; slug: string } | null> {
  const targetScope = scopes[0];
  if (!targetScope) return null;
  if (!input.userPrompt?.trim() && !input.assistantText?.trim() && !input.toolSummary?.trim()) return null;

  await ensureScopeLayout(targetScope);
  const now = input.now ?? new Date();
  const sessionKey = getSessionKey(ctx);
  const fallback = deterministicWorkSynthesis(input);
  const slug = await resolveSessionWorkSlug(targetScope, sessionKey, fallback.title, now);
  const notePath = join(targetScope.workRoot, \`\${slug}.md\`);

  const existingNote = await readFile(notePath, 'utf8').catch(() => '');
  const synthesis = (await synthesizeWorkWithModel(ctx, targetScope, existingNote, input)) ?? fallback;

  const mergedDecisions = mergeBullets(parseExistingWorkSection(existingNote, '## Decisões e Achados'), synthesis.decisions);
  const mergedOutcomes = mergeBullets(parseExistingWorkSection(existingNote, '## Resultados Consolidados'), synthesis.outcomes);
  const mergedNextSteps = mergeBullets(parseExistingWorkSection(existingNote, '## Próximos Passos'), synthesis.nextSteps, 8);

  const dateStamp = formatDateStamp(now);
  const timeStamp = formatTimeStamp(now);
  const noteContent = renderWorkSessionNote({
    title: synthesis.title,
    sessionKey,
    scopeLabel: targetScope.label,
    dateStamp,
    timeStamp,
    objective: synthesis.objective,
    decisions: mergedDecisions,
    outcomes: mergedOutcomes,
    nextSteps: mergedNextSteps,
  });

  await withFileLock(notePath, async () => {
    await writeFileAtomically(notePath, noteContent);
  });

  await refreshWorkOverview(targetScope, {
    slug,
    title: synthesis.title,
    summary: synthesis.summary,
    updatedAt: dateStamp,
  });

  return { path: notePath, overviewPath: targetScope.workOverviewPath, slug };
}

export async function recordConsolidatedWorkFact(scope: ResolvedMemoryScope, content: string, now = new Date()): Promise<void> {
  await ensureScopeLayout(scope);
  const dateStamp = formatDateStamp(now);
  const slug = \`\${dateStamp}-consolidado\`;
  const notePath = join(scope.workRoot, \`\${slug}.md\`);
  const existing = await readFile(notePath, 'utf8').catch(() => '');
  const outcomes = mergeBullets(parseExistingWorkSection(existing, '## Resultados Consolidados'), [content], 20);
  const nextContent = renderWorkSessionNote({
    title: \`Entregas Consolidadas (\${dateStamp})\`,
    sessionKey: \`consolidated-\${dateStamp}\`,
    scopeLabel: scope.label,
    dateStamp,
    timeStamp: formatTimeStamp(now),
    objective: 'Marcos e entregas consolidadas a partir dos fatos da sessão.',
    decisions: [],
    outcomes,
    nextSteps: [],
  });
  await withFileLock(notePath, async () => {
    await writeFileAtomically(notePath, nextContent);
  });
  await refreshWorkOverview(scope, {
    slug,
    title: \`Entregas Consolidadas (\${dateStamp})\`,
    summary: content.slice(0, 160),
    updatedAt: dateStamp,
  });
}
`;

export const LILKA_HOOKS_CONSOLIDATION_HELPER = `import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';
import { advanceCheckpointAndPrune, listFactFiles, parsePendingFactLines } from './_facts';
import { buildConsolidatorUserPrompt, CONSOLIDATOR_SYSTEM_PROMPT } from './_prompts';
import {
  ensureScopeLayout,
  type MemoryScopeConfig,
  type ResolvedMemoryScope,
  toSlug,
  withFileLock,
  withInternalContext,
  writeFileAtomically,
} from './_scopes';
import { isSemanticallyDuplicateText } from './_search';
import { ensureSkillScaffold } from './_skills';
import { recordConsolidatedWorkFact } from './_work-memory';

export type FactClassificationKind = 'DESCARTAR' | 'BRIEF' | 'SKILL' | 'DOMAIN' | 'WORK';

export interface ConsolidatedFactDecision {
  readonly classification: FactClassificationKind;
  readonly content?: string;
  readonly replaces?: string;
  readonly skillName?: string;
  readonly envVars?: readonly string[];
  readonly entity?: string;
  readonly event?: string;
  readonly axiomTitle?: string;
  readonly globs?: readonly string[];
  readonly triggers?: readonly string[];
  readonly structuralImpact?: boolean;
}

export interface ConsolidationTriggerEvaluation {
  readonly shouldRun: boolean;
  readonly reason: 'force' | 'on_fact' | 'threshold' | 'idle' | 'manual' | 'none';
  readonly pendingCount: number;
  readonly idleMinutes: number;
}

export interface ScopeConsolidationSummary {
  readonly scope: string;
  readonly processed: number;
  readonly discarded: number;
  readonly brief: number;
  readonly skill: number;
  readonly domain: number;
  readonly work: number;
  readonly prunedLines: number;
  readonly deletedFiles: number;
  readonly checkpoint: string | null;
  readonly briefUpdated: boolean;
}

const AXIOM_RE = /\\[AXI-(\\d+)\\]/g;
const LAST_CONSOLIDATION_SYMBOL = Symbol.for('lilka.hooks.dotagents.lastConsolidationAt');

function getLastConsolidationMap(): Map<string, number> {
  const holder = globalThis as Record<symbol, Map<string, number> | undefined>;
  let map = holder[LAST_CONSOLIDATION_SYMBOL];
  if (!map) {
    map = new Map<string, number>();
    holder[LAST_CONSOLIDATION_SYMBOL] = map;
  }
  return map;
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
  if (/\\b(?:entregue|implementado|concluido|migrado|refatorado|corrigido na sessao|pronto para)\\b/i.test(trimmed)) {
    return { classification: 'WORK', content: trimmed };
  }
  if (
    /\\b(?:usuario|user|prefere|estilo|comunicacao|sempre|nunca|nao precisa pedir|evitar|usar\\s+bun|sem comentarios|regras?)\\b/i.test(trimmed) &&
    !/\\b(?:http\\s*\\d{3}|gateway|endpoint|sqs|fila|webhook|pagamento|pedido|fatura|timeout|api)\\b/i.test(trimmed)
  ) {
    return { classification: 'BRIEF', content: trimmed };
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
  scope: ResolvedMemoryScope,
  factText: string,
  existingEntities: readonly string[],
  existingSkills: readonly string[],
): Promise<ConsolidatedFactDecision | null> {
  const engine = ctx.supportModel ?? (ctx.model.id !== 'unconfigured' ? ctx.model : undefined);
  if (!engine) return null;
  try {
    const response = await withInternalContext(() =>
      engine.generateText({
        system: CONSOLIDATOR_SYSTEM_PROMPT,
        prompt: buildConsolidatorUserPrompt({
          scopeLabel: scope.label,
          factText,
          existingEntities,
          existingSkills,
        }),
        temperature: 0.1,
        maxOutputTokens: 320,
      }),
    );
    const jsonMatch = /\\{[\\s\\S]*\\}/.exec(response.text.trim());
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as Partial<ConsolidatedFactDecision> & { classification?: string };
    const normalizedClass = parsed.classification === 'BEHAVIOR' ? 'BRIEF' : parsed.classification;
    if (!normalizedClass || !['DESCARTAR', 'BRIEF', 'SKILL', 'DOMAIN', 'WORK'].includes(normalizedClass)) {
      return null;
    }
    return {
      classification: normalizedClass as FactClassificationKind,
      content: typeof parsed.content === 'string' && parsed.content.trim() ? parsed.content.trim() : factText,
      replaces: typeof parsed.replaces === 'string' && parsed.replaces.trim() ? parsed.replaces.trim() : undefined,
      skillName: typeof parsed.skillName === 'string' ? toSlug(parsed.skillName, 48) : undefined,
      envVars: Array.isArray(parsed.envVars) ? parsed.envVars.filter((item): item is string => typeof item === 'string') : undefined,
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

async function readLearnedDirectivesFromBrief(briefPath: string): Promise<string[]> {
  const existing = await readFile(briefPath, 'utf8').catch(() => '');
  if (!existing) return [];
  const lines = existing.replaceAll('\\r\\n', '\\n').split('\\n');
  const start = lines.findIndex((line) => line.trim() === '## Diretrizes Aprendidas');
  if (start < 0) return [];
  const directives: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed.startsWith('## ')) break;
    if (trimmed.startsWith('- ')) directives.push(trimmed.slice(2).trim());
  }
  return directives;
}

async function applyBriefDirectiveUpdate(scope: ResolvedMemoryScope, content: string, replaces?: string): Promise<void> {
  await withFileLock(scope.briefPath, async () => {
    const existing = await readLearnedDirectivesFromBrief(scope.briefPath);
    const filtered = replaces ? existing.filter((line) => !line.toLowerCase().includes(replaces.toLowerCase())) : existing;
    if (!filtered.some((line) => isSemanticallyDuplicateText(content, line))) {
      filtered.push(content.trim());
    }
    await writeBriefFileUnlocked(scope, filtered);
  });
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

async function updateRootDomainsOverview(scope: ResolvedMemoryScope): Promise<void> {
  const entityEntries = await readdir(scope.domainsRoot, { withFileTypes: true }).catch(() => []);
  const items: string[] = [];
  for (const entry of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const entityDir = join(scope.domainsRoot, entry.name);
    const events = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md') && name !== 'overview.md').sort();
    items.push('- **' + entry.name + '** (\`' + entry.name + '/overview.md\`): ' + events.length + ' evento(s) mapeado(s).');
  }
  if (items.length === 0) return;
  const content = [
    \`# Domínios (\${scope.label})\`,
    '',
    'Mapa de entidades e invariantes de domínio. Arquivos específicos são injetados automaticamente via frontmatter \`globs\`/\`triggers\`.',
    '',
    ...items,
    '',
  ].join('\\n');
  await writeFileAtomically(scope.domainsOverviewPath, content);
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
      \`- **Efeitos:** \${content}\`,
      '',
      '## Integrações e Limites',
      \`- \${content}\`,
      '',
      '## Axiomas',
      \`- **[\${axiomId}] \${title}:** \${content}\`,
      '',
    ].join('\\n');
    await writeFileAtomically(eventPath, eventDoc);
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
      await writeFileAtomically(eventPath, \`\${filtered.join('\\n').trimEnd()}\\n\`);
    } else if (filtered.length !== lines.length) {
      await writeFileAtomically(eventPath, \`\${filtered.join('\\n').trimEnd()}\\n\`);
    }
  }

  const shouldUpdateOverview = existingOverview === null || isNewEvent || decision.structuralImpact === true;
  if (shouldUpdateOverview) {
    if (existingOverview === null) {
      const globs = decision.globs?.length ? JSON.stringify(decision.globs) : '[]';
      const triggers = decision.triggers?.length ? JSON.stringify(decision.triggers) : '[]';
      const overviewDoc = [
        '---',
        \`globs: \${globs}\`,
        \`triggers: \${triggers}\`,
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
      await writeFileAtomically(overviewPath, overviewDoc);
    } else {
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
        await writeFileAtomically(overviewPath, \`\${lines.join('\\n').trimEnd()}\\n\`);
      }
    }
    await updateRootDomainsOverview(scope);
  }
}

async function writeBriefFileUnlocked(scope: ResolvedMemoryScope, learnedDirectives: readonly string[]): Promise<void> {
  const domainsOverviewRaw = await readFile(scope.domainsOverviewPath, 'utf8').catch(() => '');
  const workOverviewRaw = await readFile(scope.workOverviewPath, 'utf8').catch(() => '');
  const entityEntries = await readdir(scope.domainsRoot, { withFileTypes: true }).catch(() => []);

  const entityHighlights: string[] = [];
  const frequentPointers: string[] = [];
  for (const entry of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const entityDir = join(scope.domainsRoot, entry.name);
    const files = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md') && name !== 'overview.md').sort();
    entityHighlights.push(\`- **\${entry.name}:** \${files.length} evento(s) mapeado(s).\`);
    if (files.length >= 2) {
      frequentPointers.push('- \`memories/domains/' + entry.name + '/overview.md\`');
    }
  }

  const recentWork = workOverviewRaw
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- **'))
    .slice(0, 3);

  const summaryLines = [
    \`# Brief Automático (\${scope.label})\`,
    '',
    'Gerado e mantido automaticamente pelos hooks de memória. Regras manuais do usuário vivem em \`agents.md\`.',
    '',
    ...(learnedDirectives.length > 0 ? ['## Diretrizes Aprendidas', ...learnedDirectives.map((line) => \`- \${line}\`), ''] : []),
    ...(domainsOverviewRaw.trim() && entityHighlights.length === 0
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
    ...(entityHighlights.length > 0 ? ['## Domínios', ...entityHighlights, ''] : []),
    ...(recentWork.length > 0 ? ['## Trabalho Recente', ...recentWork, ''] : []),
    ...(frequentPointers.length > 0 ? ['## Apontamentos Recorrentes', ...frequentPointers, ''] : []),
  ];

  await writeFileAtomically(scope.briefPath, \`\${summaryLines.join('\\n').trimEnd()}\\n\`);
}

export async function regenerateBrief(scope: ResolvedMemoryScope): Promise<void> {
  await withFileLock(scope.briefPath, async () => {
    const directives = await readLearnedDirectivesFromBrief(scope.briefPath);
    await writeBriefFileUnlocked(scope, directives);
  });
}

export async function evaluateConsolidationTrigger(
  scope: ResolvedMemoryScope,
  config: MemoryScopeConfig,
  options?: { force?: boolean; now?: Date },
): Promise<ConsolidationTriggerEvaluation> {
  const files = await listFactFiles(scope.factsRoot);
  let pendingCount = 0;
  let oldestPendingMs: number | null = null;

  for (const fileName of files) {
    const filePath = join(scope.factsRoot, fileName);
    const source = await readFile(filePath, 'utf8').catch(() => '');
    const { pending } = parsePendingFactLines(source);
    if (pending.length === 0) continue;
    pendingCount += pending.length;
    const info = await stat(filePath).catch(() => null);
    if (info && (oldestPendingMs === null || info.mtimeMs < oldestPendingMs)) {
      oldestPendingMs = info.mtimeMs;
    }
  }

  if (pendingCount === 0) {
    return { shouldRun: false, reason: 'none', pendingCount: 0, idleMinutes: 0 };
  }

  const nowMs = (options?.now ?? new Date()).getTime();
  const lastConsolidatedMs = getLastConsolidationMap().get(scope.agentsRoot) ?? oldestPendingMs ?? nowMs;
  const idleMinutes = Math.max(0, (nowMs - lastConsolidatedMs) / 60_000);

  if (options?.force) {
    return { shouldRun: true, reason: 'force', pendingCount, idleMinutes };
  }
  if (config.consolidationTrigger === 'manual') {
    return { shouldRun: false, reason: 'manual', pendingCount, idleMinutes };
  }
  if (config.consolidationTrigger === 'on_fact') {
    return { shouldRun: true, reason: 'on_fact', pendingCount, idleMinutes };
  }
  if (pendingCount >= config.pendingFactsThreshold) {
    return { shouldRun: true, reason: 'threshold', pendingCount, idleMinutes };
  }
  if (config.consolidationTrigger === 'hybrid' && idleMinutes >= config.idleTimeoutMinutes) {
    return { shouldRun: true, reason: 'idle', pendingCount, idleMinutes };
  }

  return { shouldRun: false, reason: 'none', pendingCount, idleMinutes };
}

export async function consolidateScopeFacts(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scope: ResolvedMemoryScope,
  config: MemoryScopeConfig,
  options?: { now?: Date },
): Promise<ScopeConsolidationSummary> {
  await ensureScopeLayout(scope);
  const lockTarget = join(scope.memoryRoot, '.consolidate');
  return withFileLock(lockTarget, async () => {
    const files = await listFactFiles(scope.factsRoot);
    const existingEntities = (await readdir(scope.domainsRoot, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name);
    const existingSkills = (await readdir(scope.skillsRoot, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name);

    let processed = 0;
    let discarded = 0;
    let brief = 0;
    let skill = 0;
    let domain = 0;
    let work = 0;
    let prunedLines = 0;
    let deletedFiles = 0;
    let lastCheckpoint: string | null = null;
    const now = options?.now ?? new Date();

    for (const fileName of files) {
      const filePath = join(scope.factsRoot, fileName);
      const source = await readFile(filePath, 'utf8').catch(() => '');
      const { pending } = parsePendingFactLines(source);
      if (pending.length === 0) continue;

      for (const fact of pending) {
        const decision =
          (await classifyFactWithModel(ctx, scope, fact.text, existingEntities, existingSkills)) ?? classifyFactDeterministically(fact.text);
        processed += 1;
        if (decision.classification === 'DESCARTAR') {
          discarded += 1;
        } else if (decision.classification === 'BRIEF') {
          await applyBriefDirectiveUpdate(scope, decision.content ?? fact.text, decision.replaces);
          brief += 1;
        } else if (decision.classification === 'SKILL') {
          await ensureSkillScaffold(scope, decision.skillName || fact.text.split(/\\s+/).slice(0, 3).join('-'), {
            content: decision.content ?? fact.text,
            replaces: decision.replaces,
            globs: decision.globs,
            triggers: decision.triggers,
            envVars: decision.envVars,
          });
          skill += 1;
        } else if (decision.classification === 'DOMAIN') {
          await applyDomainUpdate(scope, decision, fact.text);
          domain += 1;
        } else if (decision.classification === 'WORK') {
          await recordConsolidatedWorkFact(scope, decision.content ?? fact.text, now);
          work += 1;
        }
      }

      const retention = await advanceCheckpointAndPrune(filePath, pending, {
        autoPruneConsolidated: config.autoPruneConsolidated,
        retentionDays: config.retentionDays,
        now,
      });
      if (retention.checkpoint) lastCheckpoint = retention.checkpoint;
      prunedLines += retention.prunedLines;
      if (retention.deletedFile) deletedFiles += 1;
    }

    let briefUpdated = false;
    if (processed > 0) {
      await regenerateBrief(scope);
      briefUpdated = true;
      getLastConsolidationMap().set(scope.agentsRoot, now.getTime());
    }

    return {
      scope: scope.label,
      processed,
      discarded,
      brief,
      skill,
      domain,
      work,
      prunedLines,
      deletedFiles,
      checkpoint: lastCheckpoint,
      briefUpdated,
    };
  });
}
`;

export const LILKA_HOOKS_CONTEXT_HELPER = `import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';
import { matchesAnyTrigger, parseFrontmatter } from './_frontmatter';
import { ensureScopeLayout, getSessionKey, type ResolvedMemoryScope } from './_scopes';
import { hasReadInSession, markReadInSession } from './_session-cache';
import { collectActiveSkillCatalog } from './_skills';

const PRECEDENCE_HEADER = [
  '## Scope Precedence (.agents)',
  '- Technical, architecture, domain, and codebase rules: Subproject > Project > User.',
  '- Personal style and communication: User (~/.agents/agents.md) takes precedence unless overridden by explicit repository conventions.',
  '- User-owned instructions live in agents.md; automated summaries and learned directives live in memories/brief.md.',
].join('\\n');

export async function injectSessionBaselineContext(
  ctx: DotAgentsContext<Record<string, unknown>>,
  scopes: readonly ResolvedMemoryScope[],
  options?: { prompt?: string; ensureLayout?: boolean },
): Promise<Array<{ section: 'instructions' | 'memory'; content: string }>> {
  const sessionKey = getSessionKey(ctx);
  if (options?.ensureLayout && scopes[0]) {
    await ensureScopeLayout(scopes[0]);
  }

  const instructionsParts: string[] = [];
  const memoryParts: string[] = [];

  const headerKey = 'header:precedence';
  if (!hasReadInSession(sessionKey, headerKey)) {
    instructionsParts.push(PRECEDENCE_HEADER);
    markReadInSession(sessionKey, headerKey);
  }

  for (const scope of scopes) {
    if (!hasReadInSession(sessionKey, scope.agentsMdPath)) {
      const agentsContent = await readFile(scope.agentsMdPath, 'utf8').catch(() => null);
      if (agentsContent && agentsContent.trim()) {
        instructionsParts.push(\`### agents.md (\${scope.label})\\n\${agentsContent.trim()}\`);
        markReadInSession(sessionKey, scope.agentsMdPath);
      }
    }

    if (!hasReadInSession(sessionKey, scope.briefPath)) {
      const briefContent = await readFile(scope.briefPath, 'utf8').catch(() => null);
      if (briefContent && briefContent.trim()) {
        memoryParts.push(\`### memories/brief.md (\${scope.label})\\n\${briefContent.trim()}\`);
        markReadInSession(sessionKey, scope.briefPath);
      }
    }

    if (!hasReadInSession(sessionKey, scope.domainsOverviewPath)) {
      const overviewContent = await readFile(scope.domainsOverviewPath, 'utf8').catch(() => null);
      if (overviewContent && overviewContent.trim()) {
        const parsed = parseFrontmatter(overviewContent);
        if (parsed.body) {
          memoryParts.push(\`### memories/domains/overview.md (\${scope.label})\\n\${parsed.body}\`);
          markReadInSession(sessionKey, scope.domainsOverviewPath);
        }
      }
    }

    if (!hasReadInSession(sessionKey, scope.workOverviewPath)) {
      const workOverviewContent = await readFile(scope.workOverviewPath, 'utf8').catch(() => null);
      if (workOverviewContent && workOverviewContent.trim()) {
        const parsed = parseFrontmatter(workOverviewContent);
        if (parsed.body) {
          memoryParts.push(\`### memories/work/overview.md (\${scope.label})\\n\${parsed.body}\`);
          markReadInSession(sessionKey, scope.workOverviewPath);
        }
      }
    }
  }

  const catalogKey = 'catalog:skills';
  if (!hasReadInSession(sessionKey, catalogKey)) {
    const skills = await collectActiveSkillCatalog(scopes);
    if (skills.length > 0) {
      instructionsParts.push(
        [
          '### Active Skills Catalog',
          ...skills.map(
            (skill) =>
              \`- **\${skill.name}** (\${skill.scope}): \${skill.description}\${skill.hasScripts ? ' [scripts]' : ''}\${skill.hasEnvExample ? ' [.env.example]' : ''}\`,
          ),
        ].join('\\n'),
      );
      markReadInSession(sessionKey, catalogKey);
    }
  }

  if (options?.prompt && options.prompt.trim()) {
    for (const scope of scopes) {
      const entityEntries = await readdir(scope.domainsRoot, { withFileTypes: true }).catch(() => []);
      for (const entity of entityEntries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entity.isDirectory() || entity.name.startsWith('.')) continue;
        const entityDir = join(scope.domainsRoot, entity.name);
        const mdFiles = (await readdir(entityDir).catch(() => [])).filter((name) => name.endsWith('.md')).sort();
        for (const mdFile of mdFiles) {
          const fullPath = join(entityDir, mdFile);
          if (hasReadInSession(sessionKey, fullPath)) continue;
          const raw = await readFile(fullPath, 'utf8').catch(() => null);
          if (!raw) continue;
          const parsed = parseFrontmatter(raw);
          if (matchesAnyTrigger(parsed.triggers, options.prompt) && parsed.body) {
            memoryParts.push(\`### Domain \${entity.name}/\${mdFile} (\${scope.label})\\n\${parsed.body}\`);
            markReadInSession(sessionKey, fullPath);
          }
        }
      }

      const skillEntries = await readdir(scope.skillsRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of skillEntries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const skillPath = join(scope.skillsRoot, entry.name, 'SKILL.md');
        if (hasReadInSession(sessionKey, skillPath)) continue;
        const raw = await readFile(skillPath, 'utf8').catch(() => null);
        if (!raw) continue;
        const parsed = parseFrontmatter(raw);
        if (matchesAnyTrigger(parsed.triggers, options.prompt) && parsed.body) {
          memoryParts.push(\`### Skill \${entry.name} (\${scope.label})\\n\${parsed.body}\`);
          markReadInSession(sessionKey, skillPath);
        }
      }
    }
  }

  const appendContext: Array<{ section: 'instructions' | 'memory'; content: string }> = [];
  if (instructionsParts.length > 0) {
    appendContext.push({ section: 'instructions', content: instructionsParts.join('\\n\\n') });
  }
  if (memoryParts.length > 0) {
    appendContext.push({ section: 'memory', content: memoryParts.join('\\n\\n') });
  }
  return appendContext;
}
`;

export const LILKA_HOOKS_IMPORT_MEMORY_HELPER = `import { readdir, readFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { parseFrontmatter } from './_frontmatter';
import { buildScope, ensureScopeLayout, formatDateStamp, toSlug, writeFileAtomically } from './_scopes';
import { isSemanticallyDuplicateText } from './_search';
import { refreshWorkOverview } from './_work-memory';

export interface ImportedExternalMemoryReport {
  readonly targetAgentsRoot: string;
  readonly importedFiles: string[];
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

const EXTERNAL_MEMORY_DIRS = ['.claude/memory', '.cursor/memory', '.codex/memory', '.windsurf/memory'] as const;

async function collectCursorRules(workspaceRoot: string): Promise<string[]> {
  const dir = join(workspaceRoot, '.cursor', 'rules');
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && /\\.(?:mdc|md)$/i.test(entry.name))
    .map((entry) => join(dir, entry.name))
    .sort();
}

async function collectExternalMemoryFiles(workspaceRoot: string): Promise<string[]> {
  const found: string[] = [];
  for (const relDir of EXTERNAL_MEMORY_DIRS) {
    const dir = join(workspaceRoot, relDir);
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile() && /\\.(?:md|txt)$/i.test(entry.name)) {
        found.push(join(dir, entry.name));
      }
    }
  }
  return found;
}

function extractRuleBullets(markdownBody: string): string[] {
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
  const scope = buildScope('project', targetAgentsRoot, workspaceRoot, 'project');
  await ensureScopeLayout(scope);

  const ruleSources: string[] = [];
  for (const rel of RULE_FILE_CANDIDATES) {
    const candidate = join(workspaceRoot, rel);
    const raw = await readFile(candidate, 'utf8').catch(() => null);
    if (raw?.trim()) ruleSources.push(candidate);
  }
  ruleSources.push(...(await collectCursorRules(workspaceRoot)));

  const externalMemoryFiles = await collectExternalMemoryFiles(workspaceRoot);
  const importedFiles: string[] = [];
  const extractedRules: string[] = [];

  for (const sourcePath of ruleSources) {
    const raw = await readFile(sourcePath, 'utf8').catch(() => null);
    if (!raw?.trim()) continue;
    const rel = relative(workspaceRoot, sourcePath).replaceAll('\\\\', '/');
    importedFiles.push(rel);
    const parsed = parseFrontmatter(raw);
    extractedRules.push(...extractRuleBullets(parsed.body || raw));
  }

  let skippedDuplicates = 0;
  const workFiles: string[] = [];
  const today = formatDateStamp();

  for (const memoryFile of externalMemoryFiles) {
    const raw = await readFile(memoryFile, 'utf8').catch(() => null);
    if (!raw?.trim()) continue;
    const rel = relative(workspaceRoot, memoryFile).replaceAll('\\\\', '/');
    importedFiles.push(rel);
    const slug = \`imported-\${toSlug(rel.replace(/\\.[^.]+$/, ''), 48) || toSlug(basename(memoryFile), 48) || 'memory'}\`;
    const destPath = join(scope.workRoot, \`\${slug}.md\`);
    const content = \`# Memória Importada (\${rel})\\n\\n\${raw.trim()}\\n\`;
    const previous = await readFile(destPath, 'utf8').catch(() => null);
    if (previous === content) {
      skippedDuplicates += 1;
      continue;
    }
    await writeFileAtomically(destPath, content);
    await refreshWorkOverview(scope, {
      slug,
      title: \`Importado: \${rel}\`,
      summary: \`Memória importada de \${rel}.\`,
      updatedAt: today,
    });
    workFiles.push(destPath);
  }

  let updatedBriefMd = false;
  if (extractedRules.length > 0 || workFiles.length > 0) {
    const existingBrief = await readFile(scope.briefPath, 'utf8').catch(() => '');
    const existingLines = existingBrief.split(/\\r?\\n/).filter((line) => line.trim());
    const added: string[] = [];
    for (const rule of extractedRules) {
      if (existingLines.some((line) => isSemanticallyDuplicateText(rule, line)) || added.some((line) => isSemanticallyDuplicateText(rule, line))) {
        skippedDuplicates += 1;
        continue;
      }
      added.push(rule);
    }
    if (added.length > 0 || !existingBrief.trim()) {
      const heading = '## Diretrizes Aprendidas';
      const hasHeading = existingLines.some((line) => line.trim() === heading);
      const base = existingBrief.trimEnd();
      const entries = added.length > 0 ? added.map((rule) => \`- \${rule}\`) : [\`- Fontes importadas: \${importedFiles.join(', ')}\`];
      const nextBrief = base
        ? \`\${base}\${hasHeading ? '\\n' : \`\\n\\n\${heading}\\n\`}\${entries.join('\\n')}\\n\`
        : \`# Brief Automático\\n\\n\${heading}\\n\${entries.join('\\n')}\\n\`;
      await writeFileAtomically(scope.briefPath, nextBrief);
      updatedBriefMd = true;
    }
  }

  return {
    targetAgentsRoot,
    importedFiles,
    updatedBriefMd,
    workFiles,
    skippedDuplicates,
  };
}
`;
