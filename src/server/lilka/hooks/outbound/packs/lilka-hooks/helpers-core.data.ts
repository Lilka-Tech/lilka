export const LILKA_HOOKS_SCOPES_HELPER = `import { access, readFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';

export type MemoryScopeKind = 'subproject' | 'project' | 'user';

export type EvalModelPreference = 'auto' | 'support' | 'decisions' | 'agent';

export interface ResolvedMemoryScope {
  readonly scope: MemoryScopeKind;
  readonly label: string;
  readonly baseRoot: string;
  readonly agentsRoot: string;
  readonly memoryRoot: string;
  readonly legacyMemoryRoot?: string;
  readonly evalsRoot: string;
  readonly factsRoot: string;
  readonly domainsRoot: string;
  readonly workRoot: string;
  readonly skillsRoot: string;
}

export interface MemoryScopeConfig {
  readonly enforceWorkArtifacts: boolean;
  readonly workHistoryMaxBytes: number;
  readonly evalModelPreference: EvalModelPreference;
}

const DEFAULT_WORK_HISTORY_MAX_BYTES = 32_768;

export function isInternalExecution(): boolean {
  return process.env.LILKA_INTERNAL === '1' || process.env.DOTAGENTS_INTERNAL === '1';
}

export async function withInternalExecution<T>(operation: () => Promise<T>): Promise<T> {
  const prevLilka = process.env.LILKA_INTERNAL;
  const prevDotAgents = process.env.DOTAGENTS_INTERNAL;
  process.env.LILKA_INTERNAL = '1';
  process.env.DOTAGENTS_INTERNAL = '1';
  try {
    return await operation();
  } finally {
    if (prevLilka === undefined) delete process.env.LILKA_INTERNAL;
    else process.env.LILKA_INTERNAL = prevLilka;
    if (prevDotAgents === undefined) delete process.env.DOTAGENTS_INTERNAL;
    else process.env.DOTAGENTS_INTERNAL = prevDotAgents;
  }
}

export async function resolveCanonicalMemoryRoot(agentsRoot: string): Promise<string> {
  const normalized = resolve(agentsRoot);
  const canonical = join(normalized, 'memories');
  if (await pathExists(canonical)) return canonical;
  const legacy = join(normalized, 'memory');
  if (await pathExists(legacy)) return legacy;
  return canonical;
}

export function getScopeMemoryRoots(scope: ResolvedMemoryScope): string[] {
  if (scope.legacyMemoryRoot && scope.legacyMemoryRoot !== scope.memoryRoot) {
    return [scope.memoryRoot, scope.legacyMemoryRoot];
  }
  return [scope.memoryRoot];
}

export function buildScope(
  scope: MemoryScopeKind,
  agentsRoot: string,
  baseRoot: string,
  label: string,
  memoryRootOverride?: string,
): ResolvedMemoryScope {
  const normalizedAgentsRoot = resolve(agentsRoot);
  const canonicalMemoryRoot = join(normalizedAgentsRoot, 'memories');
  const legacyCandidate = join(normalizedAgentsRoot, 'memory');
  const memoryRoot = memoryRootOverride ? resolve(memoryRootOverride) : canonicalMemoryRoot;
  return {
    scope,
    label,
    baseRoot: resolve(baseRoot),
    agentsRoot: normalizedAgentsRoot,
    memoryRoot,
    ...(memoryRoot !== legacyCandidate ? { legacyMemoryRoot: legacyCandidate } : {}),
    evalsRoot: join(normalizedAgentsRoot, 'evals'),
    factsRoot: join(memoryRoot, 'facts'),
    domainsRoot: join(memoryRoot, 'domains'),
    workRoot: join(memoryRoot, 'work'),
    skillsRoot: join(normalizedAgentsRoot, 'skills'),
  };
}

async function pathExists(targetPath: string): Promise<boolean> {
  return access(targetPath)
    .then(() => true)
    .catch(() => false);
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

async function discoverSubprojectAgentsRoot(projectRoot: string, anchorPath: string | null): Promise<string | null> {
  if (!anchorPath) return null;
  const resolvedProject = resolve(projectRoot);
  const resolvedAnchor = isAbsolute(anchorPath) ? resolve(anchorPath) : resolve(resolvedProject, anchorPath);
  if (!isInsideRoot(resolvedProject, resolvedAnchor)) return null;
  let current = resolvedAnchor;
  while (current !== resolvedProject && isInsideRoot(resolvedProject, current)) {
    const candidate = join(current, '.agents');
    if (await pathExists(candidate)) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

export async function resolveMemoryScopes(
  ctx: DotAgentsContext<Record<string, unknown>>,
  targetPath?: string | null,
): Promise<ResolvedMemoryScope[]> {
  const scopes: ResolvedMemoryScope[] = [];
  const seenAgentsRoots = new Set<string>();
  const projectRoot = ctx.workspace.projectRoot ? resolve(ctx.workspace.projectRoot) : null;
  const globalAgentsRoot = resolve(ctx.workspace.globalAgentsRoot);
  const anchor = targetPath?.trim() || ctx.workspace.cwd?.trim() || null;

  if (projectRoot) {
    const registered = ctx.workspace.subprojects ?? [];
    const matchedRegistered = anchor
      ? registered.find((sub) => {
          const resolvedAnchor = isAbsolute(anchor) ? resolve(anchor) : resolve(projectRoot, anchor);
          return isInsideRoot(sub.root, resolvedAnchor);
        })
      : undefined;

    if (matchedRegistered) {
      const subAgentsRoot = join(resolve(matchedRegistered.root), '.agents');
      seenAgentsRoots.add(subAgentsRoot);
      const subMemoryRoot = await resolveCanonicalMemoryRoot(subAgentsRoot);
      scopes.push(buildScope('subproject', subAgentsRoot, matchedRegistered.root, \`subproject:\${matchedRegistered.name}\`, subMemoryRoot));
    } else {
      const discovered = await discoverSubprojectAgentsRoot(projectRoot, anchor);
      if (discovered) {
        const subAgentsRoot = join(discovered, '.agents');
        if (!seenAgentsRoots.has(subAgentsRoot)) {
          seenAgentsRoots.add(subAgentsRoot);
          const relLabel = relative(projectRoot, discovered) || 'subproject';
          const subMemoryRoot = await resolveCanonicalMemoryRoot(subAgentsRoot);
          scopes.push(buildScope('subproject', subAgentsRoot, discovered, \`subproject:\${relLabel}\`, subMemoryRoot));
        }
      }
    }

    const projectAgentsRoot =
      ctx.workspace.agentsRoot && resolve(ctx.workspace.agentsRoot) !== globalAgentsRoot
        ? resolve(ctx.workspace.agentsRoot)
        : join(projectRoot, '.agents');
    if (!seenAgentsRoots.has(projectAgentsRoot) && projectAgentsRoot !== globalAgentsRoot) {
      seenAgentsRoots.add(projectAgentsRoot);
      const projectMemoryRoot = await resolveCanonicalMemoryRoot(projectAgentsRoot);
      scopes.push(buildScope('project', projectAgentsRoot, projectRoot, 'project', projectMemoryRoot));
    }
  }

  if (!seenAgentsRoots.has(globalAgentsRoot)) {
    seenAgentsRoots.add(globalAgentsRoot);
    const userMemoryRoot = await resolveCanonicalMemoryRoot(globalAgentsRoot);
    scopes.push(buildScope('user', globalAgentsRoot, dirname(globalAgentsRoot), 'user', userMemoryRoot));
  }

  return scopes;
}

export function resolveUserFirstName(ctx: DotAgentsContext<Record<string, unknown>>): string {
  const raw = ctx.session.userName?.trim() || safeOsUsername() || 'user';
  const firstToken = raw.split(/\\s+/)[0] ?? raw;
  const slug = toSlug(firstToken, 32);
  return slug || 'user';
}

function safeOsUsername(): string {
  try {
    return userInfo().username?.trim() || '';
  } catch {
    return '';
  }
}

export function toSlug(input: string, maxLength = 64): string {
  return input
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

export function formatDateStamp(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function formatHourMinute(now = new Date()): string {
  return now.toISOString().slice(11, 16);
}

export function factFilePathForScope(scope: ResolvedMemoryScope, userFirstName: string, now = new Date()): string {
  const date = formatDateStamp(now);
  const fileName = scope.scope === 'user' ? \`\${date}.txt\` : \`\${date}-\${toSlug(userFirstName, 32) || 'user'}.txt\`;
  return join(scope.factsRoot, fileName);
}

export function evalFilePathForScope(scope: ResolvedMemoryScope, userFirstName: string, now = new Date()): string {
  const date = formatDateStamp(now);
  const fileName = scope.scope === 'user' ? \`\${date}.txt\` : \`\${date}-\${toSlug(userFirstName, 32) || 'user'}.txt\`;
  return join(scope.evalsRoot, fileName);
}

export async function readEffectiveMemoryConfig(scopes: readonly ResolvedMemoryScope[]): Promise<MemoryScopeConfig> {
  let enforceWorkArtifacts = false;
  let workHistoryMaxBytes = DEFAULT_WORK_HISTORY_MAX_BYTES;
  let evalModelPreference: EvalModelPreference = 'auto';

  for (const scope of [...scopes].reverse()) {
    const memoryConfigCandidates = [...getScopeMemoryRoots(scope)].reverse().map((root) => join(root, 'config.yaml'));
    const candidates = [...memoryConfigCandidates, join(scope.agentsRoot, 'config.yaml')];
    for (const candidate of candidates) {
      const raw = await readFile(candidate, 'utf8').catch(() => null);
      if (!raw) continue;
      const enforceMatch = /^\\s*enforce_artifacts\\s*:\\s*(true|false)\\s*$/m.exec(raw);
      if (enforceMatch) {
        enforceWorkArtifacts = enforceMatch[1] === 'true';
      }
      const maxBytesMatch = /^\\s*history_max_bytes\\s*:\\s*(\\d+)\\s*$/m.exec(raw);
      if (maxBytesMatch) {
        const parsed = Number.parseInt(maxBytesMatch[1], 10);
        if (Number.isFinite(parsed) && parsed >= 256) {
          workHistoryMaxBytes = parsed;
        }
      }
      const evalPrefMatch = /^\\s*eval_model_preference\\s*:\\s*(auto|support|decisions|agent)\\s*$/m.exec(raw);
      if (evalPrefMatch) {
        evalModelPreference = evalPrefMatch[1] as EvalModelPreference;
      }
    }
  }

  return { enforceWorkArtifacts, workHistoryMaxBytes, evalModelPreference };
}

export function getSessionKey(ctx: DotAgentsContext<Record<string, unknown>>): string {
  return ctx.session.conversationId ?? ctx.session.runId ?? 'default';
}
`;

export const LILKA_HOOKS_FRONTMATTER_HELPER = `export interface ParsedFrontmatter {
  readonly description: string;
  readonly globs: readonly string[];
  readonly triggers: readonly string[];
  readonly requires: readonly string[];
  readonly raw: Record<string, string | string[]>;
  readonly body: string;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseInlineArray(rawValue: string): string[] {
  const inner = rawValue.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index];
    if (quote) {
      if (char === quote && inner[index - 1] !== '\\\\') {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ',') {
      const cleaned = unquote(current);
      if (cleaned) items.push(cleaned);
      current = '';
      continue;
    }
    current += char;
  }
  const trailing = unquote(current);
  if (trailing) items.push(trailing);
  return items;
}

export function parseFrontmatter(source: string): ParsedFrontmatter {
  const normalized = source.replaceAll('\\r\\n', '\\n');
  if (!normalized.startsWith('---\\n')) {
    return { description: '', globs: [], triggers: [], requires: [], raw: {}, body: normalized.trim() };
  }
  const endMarker = normalized.indexOf('\\n---', 4);
  if (endMarker < 0) {
    return { description: '', globs: [], triggers: [], requires: [], raw: {}, body: normalized.trim() };
  }
  const headerText = normalized.slice(4, endMarker);
  const afterClose = normalized.slice(endMarker + 4);
  const body = afterClose.replace(/^\\n+/, '').trim();
  const raw: Record<string, string | string[]> = {};
  let activeListKey: string | null = null;

  for (const line of headerText.split('\\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const listItem = /^\\s*-\\s+(.+)$/.exec(line);
    if (listItem && activeListKey) {
      const bucket = Array.isArray(raw[activeListKey]) ? (raw[activeListKey] as string[]) : [];
      const cleaned = unquote(listItem[1]);
      if (cleaned) bucket.push(cleaned);
      raw[activeListKey] = bucket;
      continue;
    }
    const keyValue = /^([A-Za-z0-9_-]+)\\s*:\\s*(.*)$/.exec(trimmed);
    if (!keyValue) {
      activeListKey = null;
      continue;
    }
    const key = keyValue[1].toLowerCase();
    const rest = keyValue[2].trim();
    if (!rest) {
      raw[key] = [];
      activeListKey = key;
      continue;
    }
    activeListKey = null;
    if (rest.startsWith('[') && rest.endsWith(']')) {
      raw[key] = parseInlineArray(rest);
      continue;
    }
    raw[key] = unquote(rest);
  }

  const toList = (value: string | string[] | undefined): string[] => {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter(Boolean);
    return value.trim() ? [value.trim()] : [];
  };

  return {
    description: typeof raw.description === 'string' ? raw.description : '',
    globs: toList(raw.globs),
    triggers: toList(raw.triggers),
    requires: toList(raw.requires),
    raw,
    body,
  };
}

export function globToRegExp(pattern: string): RegExp {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        source += '.*';
        index += 1;
        if (pattern[index + 1] === '/') index += 1;
      } else {
        source += '[^/]*';
      }
      continue;
    }
    if (char === '?') {
      source += '[^/]';
      continue;
    }
    if (char === '{') {
      const closing = pattern.indexOf('}', index);
      if (closing > index) {
        const alternatives = pattern
          .slice(index + 1, closing)
          .split(',')
          .map((item) => item.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'));
        source += \`(?:\${alternatives.join('|')})\`;
        index = closing;
        continue;
      }
    }
    source += char.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  }
  return new RegExp(\`^\${source}$\`);
}

export function matchesGlob(pattern: string, candidate: string): boolean {
  const normalized = candidate.replaceAll('\\\\', '/').replace(/^\\.\\//, '');
  if (globToRegExp(pattern).test(normalized)) return true;
  if (!pattern.includes('/')) {
    const base = normalized.split('/').at(-1) ?? normalized;
    return globToRegExp(pattern).test(base);
  }
  if (pattern.endsWith('/**')) {
    return globToRegExp(pattern.slice(0, -3)).test(normalized);
  }
  return false;
}

export function matchesAnyGlob(globs: readonly string[], candidates: readonly string[]): boolean {
  for (const glob of globs) {
    for (const candidate of candidates) {
      if (candidate && matchesGlob(glob, candidate)) return true;
    }
  }
  return false;
}

export function matchesAnyTrigger(triggers: readonly string[], haystack: string): boolean {
  if (!haystack.trim() || triggers.length === 0) return false;
  const lowered = haystack.toLowerCase();
  return triggers.some((trigger) => trigger.trim().length > 0 && lowered.includes(trigger.trim().toLowerCase()));
}
`;

export const LILKA_HOOKS_SEARCH_HELPER = `import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface TextSearchMatch {
  readonly filePath: string;
  readonly line: string;
}

const SKIPPED_DIRS = new Set(['.git', 'node_modules']);
const RG_TIMEOUT_MS = 5_000;

export async function collectTextFiles(roots: readonly string[], excludedBasenames?: ReadonlySet<string>): Promise<string[]> {
  const collected: string[] = [];
  const walk = async (target: string, depth: number): Promise<void> => {
    if (depth > 8) return;
    const entries = await readdir(target, { withFileTypes: true }).catch(() => null);
    if (!entries) return;
    for (const entry of entries) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      const fullPath = join(target, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile() && /\\.(?:md|txt)$/i.test(entry.name) && !excludedBasenames?.has(entry.name)) {
        collected.push(fullPath);
      }
    }
  };
  for (const root of roots) {
    await walk(root, 0);
  }
  return collected;
}

export async function searchFixedTextWithRipgrepAsync(
  roots: readonly string[],
  needle: string,
  excludedGlobs: readonly string[] = [],
): Promise<string[] | null> {
  if (!needle.trim() || roots.length === 0) return [];
  const excludeArgs = excludedGlobs.flatMap((glob) => ['--glob', \`!\${glob}\`]);
  const args = [
    '--files-with-matches',
    '--fixed-strings',
    '--ignore-case',
    '--no-ignore',
    '--hidden',
    '--glob',
    '!.git',
    ...excludeArgs,
    '--',
    needle,
    ...roots,
  ];
  return new Promise<string[] | null>((resolvePromise) => {
    execFile(
      'rg',
      args,
      {
        encoding: 'utf8',
        env: { ...process.env, LILKA_INTERNAL: '1', DOTAGENTS_INTERNAL: '1' },
        maxBuffer: 4 * 1024 * 1024,
        timeout: RG_TIMEOUT_MS,
      },
      (error, stdout) => {
        if (error) {
          const err = error as NodeJS.ErrnoException & { code?: number | string };
          if (err.code === 1 || err.code === '1') {
            resolvePromise([]);
            return;
          }
          resolvePromise(null);
          return;
        }
        resolvePromise(
          String(stdout ?? '')
            .split(/\\r?\\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        );
      },
    );
  });
}

/**
 * Non-blocking compatibility stub for legacy synchronous callers.
 * Prefer \`searchFixedTextWithRipgrepAsync\` so subprocess execution never blocks the event loop.
 */
export function searchFixedTextWithRipgrep(
  _roots: readonly string[],
  _needle: string,
  _excludedGlobs: readonly string[] = [],
): string[] | null {
  return null;
}

export async function readAllIndexedCorpusLines(
  roots: readonly string[],
  singleFiles: readonly string[],
  excludedBasenames?: ReadonlySet<string>,
): Promise<TextSearchMatch[]> {
  const files = new Set<string>(singleFiles);
  for (const file of await collectTextFiles(roots, excludedBasenames)) {
    files.add(file);
  }
  const matches: TextSearchMatch[] = [];
  for (const filePath of files) {
    const content = await readFile(filePath, 'utf8').catch(() => null);
    if (!content) continue;
    for (const rawLine of content.split(/\\r?\\n/)) {
      const trimmed = rawLine.trim();
      if (trimmed) matches.push({ filePath, line: trimmed });
    }
  }
  return matches;
}

export function normalizeForComparison(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/^\\[\\d{2}:\\d{2}(?::\\d{2})?\\]\\s*/, '')
    .replace(/^[-*]\\s*/, '')
    .replace(/\\*\\*\\[AXI-\\d+\\][^:]*:\\*\\*\\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const DEDUP_STOP_WORDS = new Set([
  'a',
  'o',
  'e',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'um',
  'uma',
  'para',
  'por',
  'com',
  'que',
  'se',
  'ao',
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'when',
  'then',
  'are',
  'was',
]);

export function significantTokens(text: string): Set<string> {
  return new Set(
    normalizeForComparison(text)
      .split(' ')
      .filter((token) => token.length >= 3 && !DEDUP_STOP_WORDS.has(token)),
  );
}

export function isSemanticallyDuplicateText(candidate: string, existingLine: string): boolean {
  const normCandidate = normalizeForComparison(candidate);
  const normExisting = normalizeForComparison(existingLine);
  if (!normCandidate || !normExisting) return false;
  if (normExisting.includes(normCandidate) || normCandidate.includes(normExisting)) {
    const shorter = Math.min(normCandidate.length, normExisting.length);
    if (shorter >= 18) return true;
  }
  const left = significantTokens(normCandidate);
  const right = significantTokens(normExisting);
  if (left.size === 0 || right.size === 0) return false;
  let overlap = 0;
  for (const token of left) {
    if (right.has(token)) overlap += 1;
  }
  const containment = overlap / Math.min(left.size, right.size);
  const jaccard = overlap / (left.size + right.size - overlap);
  return containment >= 0.8 || jaccard >= 0.65;
}
`;

export const LILKA_HOOKS_SESSION_CACHE_HELPER = `const GLOBAL_CACHE_SYMBOL = Symbol.for('lilka.hooks.dotagents.sessionReadCache');

function getStore(): Map<string, Set<string>> {
  const holder = globalThis as Record<symbol, Map<string, Set<string>> | undefined>;
  let store = holder[GLOBAL_CACHE_SYMBOL];
  if (!store) {
    store = new Map<string, Set<string>>();
    holder[GLOBAL_CACHE_SYMBOL] = store;
  }
  return store;
}

export function hasReadInSession(sessionKey: string, entryKey: string): boolean {
  return getStore().get(sessionKey)?.has(entryKey) ?? false;
}

export function markReadInSession(sessionKey: string, entryKey: string): void {
  const store = getStore();
  let bucket = store.get(sessionKey);
  if (!bucket) {
    bucket = new Set<string>();
    store.set(sessionKey, bucket);
  }
  bucket.add(entryKey);
}

export function clearSessionReadCache(sessionKey: string): void {
  getStore().delete(sessionKey);
}

export function clearAllSessionReadCaches(): void {
  getStore().clear();
}
`;
