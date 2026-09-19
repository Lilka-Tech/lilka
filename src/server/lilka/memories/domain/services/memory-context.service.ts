import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';
import type { MemoryContextBundle, MemoryContextEntry, MemoryDegradation, MemoryScopeContext } from './memory-context.types';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

export type BuildMemoryContextInput = {
  userProfileId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  query?: string;
  preserveEntries?: boolean;
  abortSignal?: AbortSignal;
};

/**
 * Injection tuning constants. Deterministic, dependency-free, and centralised
 * here so the injection budget/ranking can be tuned without touching logic.
 */
export const MEMORY_INJECTION_TUNING = {
  /**
   * Per-scope character budgets. USER and PROJECT memory are bounded
   * independently so a large briefing in one scope can never evict the other.
   * Within a scope the briefing (durable operating context) and the relevant
   * query results each get their own slice.
   */
  budget: {
    userBriefingChars: 6_000,
    userRelevantChars: 3_000,
    projectBriefingChars: 6_000,
    projectRelevantChars: 3_000,
  },
  /** Final number of relevant entries kept after deterministic re-ranking. */
  relevantLimit: 6,
  /**
   * Candidate set requested from memory_query before Lilka-side re-ranking.
   * Larger than relevantLimit so re-ranking has material to work with; the
   * provider is free to return fewer.
   */
  relevantCandidateLimit: 12,
  /**
   * Candidate briefing pages requested from the provider. memory_briefing only
   * exposes recency (recent_pages_limit); we over-fetch and then apply the
   * Lilka-side importance heuristic before truncating to the budget.
   */
  briefingCandidatePages: 20,
} as const;

/**
 * Words that mark a memory as a durable rule/convention/decision rather than a
 * transient log. Used only as a deterministic importance heuristic on the
 * Lilka side; no provider parameters are invented.
 */
const DURABILITY_MARKERS = [
  // English
  'always',
  'never',
  'must',
  'must not',
  'should',
  'rule',
  'convention',
  'standard',
  'policy',
  'decision',
  'decided',
  'prefer',
  'required',
  'requirement',
  'guideline',
  'constraint',
  'invariant',
  'do not',
  "don't",
  // Portuguese (pt-BR) — the product's system prompts and UI are pt-BR
  'sempre',
  'nunca',
  'deve',
  'deverá',
  'obrigatório',
  'regra',
  'regras',
  'convenção',
  'padrão',
  'política',
  'decisão',
  'decidido',
  'preferir',
  'requisito',
  'restrição',
  'invariante',
  'não faça',
  'não use',
];

/** Words that mark a memory as transient/low-durability. */
const TRANSIENCE_MARKERS = [
  // English
  'log',
  'logged',
  'temporary',
  'temp',
  'todo',
  'wip',
  'debug',
  'note to self',
  'scratch',
  // Portuguese (pt-BR)
  'temporário',
  'rascunho',
  'anotação',
  'provisório',
];

/**
 * Compile markers into a single unicode-aware, word-boundary regex so a marker
 * only matches whole words (e.g. "log" must not match "dialog"/"login", "temp"
 * must not match "template"). Multi-word markers allow flexible whitespace.
 * `(?<!\p{L})…(?!\p{L})` is used instead of `\b` because `\b` is not
 * unicode-aware for accented pt-BR letters.
 */
function compileMarkerPattern(markers: readonly string[]): RegExp {
  const escaped = markers
    .map((marker) =>
      marker
        .split(/\s+/)
        .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s+'),
    )
    .sort((a, b) => b.length - a.length);
  return new RegExp(`(?<!\\p{L})(?:${escaped.join('|')})(?!\\p{L})`, 'giu');
}

const DURABILITY_PATTERN = compileMarkerPattern(DURABILITY_MARKERS);
const TRANSIENCE_PATTERN = compileMarkerPattern(TRANSIENCE_MARKERS);

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'but',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'is',
  'are',
  'was',
  'were',
  'be',
  'this',
  'that',
  'these',
  'those',
  'it',
  'as',
  'at',
  'by',
  'from',
  'how',
  'what',
  'why',
  'when',
  'where',
  'do',
  'does',
  'can',
  'i',
  'we',
  'you',
  'my',
  'our',
  'me',
  // Portuguese (pt-BR)
  'o',
  'os',
  'as',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'que',
  'e',
  'ou',
  'para',
  'por',
  'com',
  'em',
  'no',
  'na',
  'um',
  'uma',
  'não',
  'se',
  'como',
  'qual',
  'quando',
  'onde',
  'eu',
  'nós',
  'você',
  'meu',
  'minha',
  'nosso',
]);

type DiscreteEntry = {
  id?: string;
  path?: string;
  title?: string;
  content: string;
};

@Injectable()
export class MemoryContextService {
  constructor(
    private readonly gateway: ScopedMemoryMcpGateway,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @Optional() @InjectPinoLogger(MemoryContextService.name) private readonly logger?: PinoLogger,
  ) {}

  async build(input: BuildMemoryContextInput): Promise<MemoryContextBundle> {
    input.abortSignal?.throwIfAborted();
    const [userMemory, projectMemory] = await Promise.all([
      input.userProfileId ? this.buildScope(MemoryScopeType.USER, input.userProfileId, input.query ?? '', undefined, input) : undefined,
      input.projectId ? this.buildProjectScope(input.projectId, input.query ?? '', input) : undefined,
    ]);
    input.abortSignal?.throwIfAborted();
    const warnings = [userMemory?.degraded, projectMemory?.degraded].filter((degraded): degraded is MemoryDegradation => Boolean(degraded));
    // A degraded scope with no content must not be attached as memory (it would
    // render an empty block and trip hasMemoryContext); its signal still flows
    // through `warnings` so upstream can report the failure.
    const attach = (scope?: MemoryScopeContext): MemoryScopeContext | undefined => (scope && (scope.profile || scope.entries.length > 0) ? scope : undefined);
    const attachedUser = attach(userMemory);
    const attachedProject = attach(projectMemory);
    return {
      ...(attachedUser ? { userMemory: attachedUser } : {}),
      ...(attachedProject ? { projectMemory: attachedProject } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  private async buildProjectScope(projectId: string, query: string, options: BuildMemoryContextInput): Promise<MemoryScopeContext | undefined> {
    const project = await this.projects.findOne({
      where: { id: projectId as never },
    });
    if (!project?.localFolderPath) return undefined;
    return this.buildScope(MemoryScopeType.PROJECT, projectId, query, project, options);
  }

  private async buildScope(
    scopeType: MemoryScopeType,
    scopeId: string,
    query: string,
    project?: ProjectEntity,
    options?: BuildMemoryContextInput,
  ): Promise<MemoryScopeContext | undefined> {
    const budget = this.scopeBudget(scopeType);
    try {
      const scope = {
        type: scopeType === MemoryScopeType.USER ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT,
        id: scopeId,
      } as const;
      if (
        !(await this.gateway.hasStore({
          backend: MemoryBackendKind.OPERATIONAL,
          scope,
          project,
        }))
      )
        return undefined;
      const [briefing, relevant] = await Promise.all([
        this.gateway.callTool({
          backend: MemoryBackendKind.OPERATIONAL,
          scope,
          project,
          access: ['read'],
          name: 'memory_briefing',
          abortSignal: options?.abortSignal,
          // Over-fetch recent pages; importance ranking is applied Lilka-side below.
          args: {
            recent_pages_limit: MEMORY_INJECTION_TUNING.briefingCandidatePages,
          },
        }),
        query.trim()
          ? this.gateway.callTool({
              backend: MemoryBackendKind.OPERATIONAL,
              scope,
              project,
              access: ['read'],
              name: 'memory_query',
              abortSignal: options?.abortSignal,
              args: {
                query,
                limit: MEMORY_INJECTION_TUNING.relevantCandidateLimit,
              },
            })
          : null,
      ]);
      options?.abortSignal?.throwIfAborted();

      if (options?.preserveEntries) {
        const relevantEntries = this.contextEntries(this.textContent(relevant), `${scopeType}:${scopeId}`, 'query', query, budget.relevantChars);
        const briefingEntries = this.contextEntries(this.textContent(briefing), `${scopeType}:${scopeId}`, 'briefing', query, budget.briefingChars);
        const unique = new Map([...relevantEntries, ...briefingEntries].map((entry) => [entry.id, entry]));
        const entries = [...unique.values()];
        return entries.length ? { scopeType, scopeId, entries } : undefined;
      }

      const briefingText = this.rankBriefing(this.textContent(briefing), budget.briefingChars);
      const relevantText = this.rankRelevant(this.textContent(relevant), query, budget.relevantChars);
      if (!briefingText && !relevantText) return undefined;
      return {
        scopeType,
        scopeId,
        ...(briefingText
          ? {
              profile: {
                id: `ai-memory:${scopeId}:briefing`,
                version: 1,
                content: briefingText,
              },
            }
          : {}),
        entries: relevantText
          ? [
              {
                id: `ai-memory:${scopeId}:query`,
                title: 'Relevant operational memory',
                content: relevantText,
              },
            ]
          : [],
      };
    } catch (error) {
      options?.abortSignal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      this.logger?.warn?.({ scopeType, scopeId, error: reason }, 'Operational memory context unavailable; continuing without injected memory');
      // Surface a visible degradation signal so upstream can report that memory
      // did not load, without blocking generation.
      return {
        scopeType,
        scopeId,
        entries: [],
        degraded: { scopeType, scopeId, reason },
      };
    }
  }

  /** Preserve runtime-owned identity for explicit selection while retaining each existing budget. */
  private contextEntries(text: string, scopeKey: string, source: 'query' | 'briefing', query: string, budgetChars: number): MemoryContextEntry[] {
    if (!text) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const list = this.entryList(parsed);
    if (list?.length === 0) return [];
    const entries = this.discreteEntries(text) ?? [{ content: this.withoutRecordIds(text) }];
    const tokens = this.queryTokens(query);
    const ranked = entries
      .map((entry, index) => ({
        entry,
        index,
        score: source === 'query' ? this.overlapScore(tokens, entry) : this.importanceScore(entry.content),
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const result: MemoryContextEntry[] = [];
    let remaining = budgetChars;
    for (const { entry, index } of ranked) {
      if (remaining <= 0) break;
      const content = this.truncateAtBoundary(this.renderEntry(entry), remaining);
      if (!content.trim()) continue;
      result.push({
        id: `${scopeKey}:${entry.id ?? entry.path ?? `${source}:${index}`}`,
        title: entry.title ?? entry.path ?? (source === 'query' ? 'Relevant operational memory' : 'Operational briefing'),
        content,
      });
      remaining -= content.length + 1;
    }
    return result;
  }

  private scopeBudget(scopeType: MemoryScopeType): {
    briefingChars: number;
    relevantChars: number;
  } {
    const tuning = MEMORY_INJECTION_TUNING.budget;
    return scopeType === MemoryScopeType.USER
      ? {
          briefingChars: tuning.userBriefingChars,
          relevantChars: tuning.userRelevantChars,
        }
      : {
          briefingChars: tuning.projectBriefingChars,
          relevantChars: tuning.projectRelevantChars,
        };
  }

  /**
   * Briefing ranking (Task 5). memory_briefing only exposes recency, so when the
   * response is a discrete list of pages we re-order it by a deterministic
   * importance/durability heuristic (durable rules/decisions before transient
   * logs) while still respecting recency as a tiebreaker. Opaque blobs are kept
   * as-is. The result is bounded to the scope's briefing budget.
   */
  private rankBriefing(text: string, budgetChars: number): string {
    if (!text) return '';
    const entries = this.discreteEntries(text);
    if (!entries) return this.withoutRecordIds(text).slice(0, budgetChars);
    const ranked = entries
      .map((entry, index) => ({
        entry,
        index,
        importance: this.importanceScore(entry.content),
      }))
      // Stable sort: higher importance first, recency (original order) as tiebreaker.
      .sort((a, b) => b.importance - a.importance || a.index - b.index)
      .map(({ entry }) => this.renderEntry(entry));
    return this.joinWithinBudget(ranked, budgetChars);
  }

  /**
   * Query re-ranking/expansion (Task 4). Expands the query into salient keyword
   * tokens (deterministic, no LLM/network), then re-ranks discrete result
   * entries by term-overlap score before truncating to relevantLimit. Opaque
   * text blobs degrade gracefully to the previous behaviour (bounded slice).
   */
  private rankRelevant(text: string, query: string, budgetChars: number): string {
    if (!text) return '';
    const entries = this.discreteEntries(text);
    if (!entries) return this.withoutRecordIds(text).slice(0, budgetChars);
    const tokens = this.queryTokens(query);
    const ranked = entries
      .map((entry, index) => ({
        entry,
        index,
        score: this.overlapScore(tokens, entry),
      }))
      // Stable sort: higher overlap first, original order as tiebreaker.
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, MEMORY_INJECTION_TUNING.relevantLimit)
      .map(({ entry }) => this.renderEntry(entry));
    return this.joinWithinBudget(ranked, budgetChars);
  }

  /** Salient query tokens for relevance scoring: lowercased, stopword-filtered
   * (EN + pt-BR), deduped. Stopwords are dropped so they do not inflate overlap
   * scores; if the query is entirely stopwords we fall back to the raw tokens so
   * scoring still has something to match. */
  private queryTokens(query: string): string[] {
    const raw = this.tokenize(query);
    const salient = raw.filter((token) => token.length > 2 && !STOPWORDS.has(token));
    return [...new Set(salient.length > 0 ? salient : raw)];
  }

  private tokenize(value: string): string[] {
    return value
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .filter(Boolean);
  }

  /** Term-overlap relevance between expanded query tokens and an entry's text.
   * Matches in the path/title (strong relevance signals) are weighted above
   * matches in the body so a page whose title is the query outranks a page that
   * merely mentions the term once in a long body. */
  private overlapScore(queryTokens: string[], entry: DiscreteEntry): number {
    if (queryTokens.length === 0) return 0;
    const label = new Set(this.tokenize(`${entry.path ?? ''} ${entry.title ?? ''}`));
    const body = new Set(this.tokenize(entry.content));
    let score = 0;
    for (const token of new Set(queryTokens)) {
      if (label.has(token)) score += 3;
      else if (body.has(token)) score += 1;
    }
    return score;
  }

  /** Deterministic durability heuristic: durable rules/decisions score higher.
   * Uses whole-word (unicode-aware) matching to avoid substring false positives
   * such as "log" in "dialog" or "temp" in "template". */
  private importanceScore(text: string): number {
    const durable = this.countMatches(text, DURABILITY_PATTERN);
    const transient = this.countMatches(text, TRANSIENCE_PATTERN);
    return durable * 2 - transient;
  }

  private countMatches(text: string, pattern: RegExp): number {
    // Reset lastIndex because the pattern is compiled with the global flag.
    pattern.lastIndex = 0;
    let count = 0;
    while (pattern.exec(text) !== null) count += 1;
    return count;
  }

  /**
   * Interprets the provider text as discrete entries when possible so ranking
   * can operate on them. Recognises `{hits:[...]}`, `{pages:[...]}`, and bare
   * arrays. Returns undefined for opaque blobs (caller keeps current behaviour).
   */
  private discreteEntries(text: string): DiscreteEntry[] | undefined {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return undefined;
    }
    const list = this.entryList(parsed);
    if (!list) return undefined;
    const entries = list.map((item) => this.toDiscreteEntry(item)).filter((entry): entry is DiscreteEntry => Boolean(entry?.content.trim()));
    return entries.length > 0 ? entries : undefined;
  }

  private entryList(parsed: unknown): unknown[] | undefined {
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      for (const key of ['hits', 'pages', 'results', 'entries', 'memories']) {
        const value = (parsed as Record<string, unknown>)[key];
        if (Array.isArray(value)) return value;
      }
    }
    return undefined;
  }

  private toDiscreteEntry(item: unknown): DiscreteEntry | undefined {
    if (typeof item === 'string') return { content: item };
    if (!item || typeof item !== 'object') return undefined;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : undefined;
    const path = typeof record.path === 'string' ? record.path : undefined;
    const title = typeof record.title === 'string' ? record.title : undefined;
    const contentSource = ['snippet', 'content', 'text', 'body', 'summary'].map((key) => record[key]).find((value) => typeof value === 'string');
    const content = typeof contentSource === 'string' ? contentSource : this.withoutRecordIds(JSON.stringify(record));
    return {
      ...(id ? { id } : {}),
      ...(path ? { path } : {}),
      ...(title ? { title } : {}),
      content,
    };
  }

  private renderEntry(entry: DiscreteEntry): string {
    const label = [entry.path, entry.title].filter(Boolean).join(' — ');
    return this.withoutRecordIds(`${label ? `${label}: ` : ''}${entry.content}`.trim());
  }

  /** Joins rendered entries newline-separated without exceeding the budget. */
  private joinWithinBudget(parts: string[], budgetChars: number): string {
    const kept: string[] = [];
    let used = 0;
    for (const part of parts) {
      if (!part) continue;
      const cost = part.length + (kept.length > 0 ? 1 : 0);
      if (used + cost > budgetChars) {
        if (kept.length === 0) return this.truncateAtBoundary(part, budgetChars);
        break;
      }
      kept.push(part);
      used += cost;
    }
    return kept.join('\n');
  }

  /** Truncate to a sentence or word boundary near the budget so a rule is not
   * severed mid-word (which could invert meaning, e.g. cutting "must not"). */
  private truncateAtBoundary(text: string, budgetChars: number): string {
    if (text.length <= budgetChars) return text;
    const slice = text.slice(0, budgetChars);
    const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('\n'));
    if (sentenceEnd >= budgetChars * 0.6) return slice.slice(0, sentenceEnd + 1).trimEnd();
    const wordEnd = slice.lastIndexOf(' ');
    return (wordEnd >= budgetChars * 0.6 ? slice.slice(0, wordEnd) : slice).trimEnd();
  }

  private withoutRecordIds(text: string): string {
    const strip = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(strip);
      if (value && typeof value === 'object')
        return Object.fromEntries(
          Object.entries(value)
            .filter(([key]) => key !== 'id')
            .map(([key, item]) => [key, strip(item)]),
        );
      return value;
    };
    try {
      return JSON.stringify(strip(JSON.parse(text)));
    } catch {
      return text;
    }
  }

  private textContent(value: unknown): string {
    if (!Array.isArray(value)) return '';
    return value
      .filter((part): part is { type: 'text'; text: string } =>
        Boolean(part && typeof part === 'object' && (part as { type?: unknown }).type === 'text' && typeof (part as { text?: unknown }).text === 'string'),
      )
      .map((part) => part.text.trim())
      .filter(Boolean)
      .join('\n');
  }
}
