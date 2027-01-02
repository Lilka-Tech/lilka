export const LILKA_HOOKS_SCOPES_HELPER = `import { AsyncLocalStorage } from 'node:async_hooks';
import { access, mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { DotAgentsContext } from '@dotagents/sdk';

export type MemoryScopeKind = 'subproject' | 'project' | 'user';
export type ConsolidationTriggerMode = 'hybrid' | 'threshold' | 'on_fact' | 'manual';
export type EvalModelPreference = 'auto' | 'support' | 'decisions' | 'agent';

export interface ResolvedMemoryScope {
  readonly scope: MemoryScopeKind;
  readonly label: string;
  readonly baseRoot: string;
  readonly agentsRoot: string;
  readonly agentsMdPath: string;
  readonly factsRoot: string;
  readonly memoryRoot: string;
  readonly briefPath: string;
  readonly domainsRoot: string;
  readonly domainsOverviewPath: string;
  readonly workRoot: string;
  readonly workOverviewPath: string;
  readonly skillsRoot: string;
  readonly evalsRoot: string;
}

export interface MemoryScopeConfig {
  readonly consolidationTrigger: ConsolidationTriggerMode;
  readonly pendingFactsThreshold: number;
  readonly idleTimeoutMinutes: number;
  readonly autoPruneConsolidated: boolean;
  readonly retentionDays: number;
  readonly evalModelPreference: EvalModelPreference;
}

const DEFAULT_PENDING_FACTS_THRESHOLD = 15;
const DEFAULT_IDLE_TIMEOUT_MINUTES = 10;
const DEFAULT_RETENTION_DAYS = 7;
const STALE_LOCK_AGE_MS = 60_000;
const LOCK_RETRY_DELAY_MS = 25;
const LOCK_MAX_ATTEMPTS = 200;

const IN_PROCESS_LOCKS_SYMBOL = Symbol.for('lilka.hooks.dotagents.fileLocks');
const INTERNAL_EXECUTION_ALS_SYMBOL = Symbol.for('lilka.hooks.dotagents.internalExecutionAls');

function getInternalExecutionAls(): AsyncLocalStorage<boolean> {
  const holder = globalThis as Record<symbol, AsyncLocalStorage<boolean> | undefined>;
  let als = holder[INTERNAL_EXECUTION_ALS_SYMBOL];
  if (!als) {
    als = new AsyncLocalStorage<boolean>();
    holder[INTERNAL_EXECUTION_ALS_SYMBOL] = als;
  }
  return als;
}

function getInProcessLocks(): Map<string, Promise<unknown>> {
  const holder = globalThis as Record<symbol, Map<string, Promise<unknown>> | undefined>;
  let locks = holder[IN_PROCESS_LOCKS_SYMBOL];
  if (!locks) {
    locks = new Map<string, Promise<unknown>>();
    holder[IN_PROCESS_LOCKS_SYMBOL] = locks;
  }
  return locks;
}

export function isInternalExecution(): boolean {
  return (
    process.env.LILKA_INTERNAL === '1' ||
    process.env.DOTAGENTS_INTERNAL === '1' ||
    getInternalExecutionAls().getStore() === true
  );
}

export async function withInternalContext<T>(operation: () => Promise<T>): Promise<T> {
  return getInternalExecutionAls().run(true, operation);
}

export async function withInternalExecution<T>(operation: () => Promise<T>): Promise<T> {
  return getInternalExecutionAls().run(true, async () => {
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
  });
}

export async function writeFileAtomically(filePath: string, content: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = \`\${filePath}.\${process.pid}.\${Date.now()}.\${Math.random().toString(36).slice(2, 8)}.tmp\`;
  await writeFile(tempPath, content, 'utf8');
  try {
    await rename(tempPath, filePath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

export async function withFileLock<T>(targetPath: string, operation: () => Promise<T>): Promise<T> {
  const canonical = resolve(targetPath);
  const locks = getInProcessLocks();
  const previous = locks.get(canonical) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(() => runWithDiskLock(canonical, operation));
  const tracked = run.finally(() => {
    if (locks.get(canonical) === tracked) locks.delete(canonical);
  });
  locks.set(canonical, tracked);
  return run;
}

async function runWithDiskLock<T>(canonicalTarget: string, operation: () => Promise<T>): Promise<T> {
  const lockPath = \`\${canonicalTarget}.lock\`;
  await mkdir(dirname(lockPath), { recursive: true });
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  for (let attempt = 0; attempt < LOCK_MAX_ATTEMPTS; attempt += 1) {
    try {
      handle = await open(lockPath, 'wx');
      await handle.writeFile(\`\${process.pid}:\${Date.now()}\\n\`, 'utf8');
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw error;
      const info = await stat(lockPath).catch(() => null);
      if (info && Date.now() - info.mtimeMs > STALE_LOCK_AGE_MS) {
        await unlink(lockPath).catch(() => undefined);
        continue;
      }
      await new Promise((done) => setTimeout(done, LOCK_RETRY_DELAY_MS));
    }
  }
  try {
    return await operation();
  } finally {
    await handle?.close().catch(() => undefined);
    if (handle) {
      await unlink(lockPath).catch(() => undefined);
    }
  }
}

export function buildScope(scope: MemoryScopeKind, agentsRoot: string, baseRoot: string, label: string): ResolvedMemoryScope {
  const normalizedAgentsRoot = resolve(agentsRoot);
  const memoryRoot = join(normalizedAgentsRoot, 'memories');
  const domainsRoot = join(memoryRoot, 'domains');
  const workRoot = join(memoryRoot, 'work');
  return {
    scope,
    label,
    baseRoot: resolve(baseRoot),
    agentsRoot: normalizedAgentsRoot,
    agentsMdPath: join(normalizedAgentsRoot, 'agents.md'),
    factsRoot: join(normalizedAgentsRoot, 'facts'),
    memoryRoot,
    briefPath: join(memoryRoot, 'brief.md'),
    domainsRoot,
    domainsOverviewPath: join(domainsRoot, 'overview.md'),
    workRoot,
    workOverviewPath: join(workRoot, 'overview.md'),
    skillsRoot: join(normalizedAgentsRoot, 'skills'),
    evalsRoot: join(normalizedAgentsRoot, 'evals', 'signals'),
  };
}

export async function ensureScopeGitignore(agentsRoot: string): Promise<void> {
  const gitignorePath = join(resolve(agentsRoot), '.gitignore');
  const requiredEntries = ['.env', 'skills/*/.env', '*.lock', '*.tmp'];
  await withFileLock(gitignorePath, async () => {
    const existing = await readFile(gitignorePath, 'utf8').catch(() => '');
    const lines = existing
      .replaceAll('\\r\\n', '\\n')
      .split('\\n')
      .map((line) => line.trim());
    const missing = requiredEntries.filter((entry) => !lines.includes(entry));
    if (missing.length === 0 && existing) return;
    const base = existing.trimEnd();
    const next = base ? \`\${base}\\n\${missing.join('\\n')}\\n\` : \`\${requiredEntries.join('\\n')}\\n\`;
    await writeFileAtomically(gitignorePath, next);
  });
}

export async function ensureScopeLayout(scope: ResolvedMemoryScope): Promise<void> {
  await Promise.all([
    mkdir(scope.factsRoot, { recursive: true }),
    mkdir(scope.domainsRoot, { recursive: true }),
    mkdir(scope.workRoot, { recursive: true }),
    mkdir(scope.skillsRoot, { recursive: true }),
  ]);
  await ensureScopeGitignore(scope.agentsRoot);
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
      scopes.push(buildScope('subproject', subAgentsRoot, matchedRegistered.root, \`subproject:\${matchedRegistered.name}\`));
    } else {
      const discovered = await discoverSubprojectAgentsRoot(projectRoot, anchor);
      if (discovered) {
        const subAgentsRoot = join(discovered, '.agents');
        if (!seenAgentsRoots.has(subAgentsRoot)) {
          seenAgentsRoots.add(subAgentsRoot);
          const relLabel = relative(projectRoot, discovered) || 'subproject';
          scopes.push(buildScope('subproject', subAgentsRoot, discovered, \`subproject:\${relLabel}\`));
        }
      }
    }

    const projectAgentsRoot =
      ctx.workspace.agentsRoot && resolve(ctx.workspace.agentsRoot) !== globalAgentsRoot
        ? resolve(ctx.workspace.agentsRoot)
        : join(projectRoot, '.agents');
    if (!seenAgentsRoots.has(projectAgentsRoot) && projectAgentsRoot !== globalAgentsRoot) {
      seenAgentsRoots.add(projectAgentsRoot);
      scopes.push(buildScope('project', projectAgentsRoot, projectRoot, 'project'));
    }
  }

  if (!seenAgentsRoots.has(globalAgentsRoot)) {
    seenAgentsRoots.add(globalAgentsRoot);
    scopes.push(buildScope('user', globalAgentsRoot, dirname(globalAgentsRoot), 'user'));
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

export function formatTimeStamp(now = new Date()): string {
  return now.toISOString().slice(11, 19);
}

export function factFilePathForScope(scope: ResolvedMemoryScope, userFirstName: string, now = new Date()): string {
  const date = formatDateStamp(now);
  const fileName = scope.scope === 'user' ? \`\${date}.md\` : \`\${date}-\${toSlug(userFirstName, 32) || 'user'}.md\`;
  return join(scope.factsRoot, fileName);
}

export function evalFilePathForScope(scope: ResolvedMemoryScope, userFirstName: string, now = new Date()): string {
  const date = formatDateStamp(now);
  const fileName = scope.scope === 'user' ? \`\${date}.txt\` : \`\${date}-\${toSlug(userFirstName, 32) || 'user'}.txt\`;
  return join(scope.evalsRoot, fileName);
}

export async function readEffectiveMemoryConfig(scopes: readonly ResolvedMemoryScope[]): Promise<MemoryScopeConfig> {
  let consolidationTrigger: ConsolidationTriggerMode = 'hybrid';
  let pendingFactsThreshold = DEFAULT_PENDING_FACTS_THRESHOLD;
  let idleTimeoutMinutes = DEFAULT_IDLE_TIMEOUT_MINUTES;
  let autoPruneConsolidated = true;
  let retentionDays = DEFAULT_RETENTION_DAYS;
  let evalModelPreference: EvalModelPreference = 'auto';

  for (const scope of [...scopes].reverse()) {
    const candidates = [join(scope.memoryRoot, 'config.yaml'), join(scope.agentsRoot, 'config.yaml')];
    for (const candidate of candidates) {
      const raw = await readFile(candidate, 'utf8').catch(() => null);
      if (!raw) continue;
      const triggerMatch = /^\\s*trigger\\s*:\\s*(hybrid|threshold|on_fact|manual)\\s*$/m.exec(raw);
      if (triggerMatch) consolidationTrigger = triggerMatch[1] as ConsolidationTriggerMode;

      const thresholdMatch = /^\\s*pending_facts_threshold\\s*:\\s*(\\d+)\\s*$/m.exec(raw);
      if (thresholdMatch) {
        const parsed = Number.parseInt(thresholdMatch[1], 10);
        if (Number.isFinite(parsed) && parsed >= 1) pendingFactsThreshold = parsed;
      }

      const idleMatch = /^\\s*idle_timeout_minutes\\s*:\\s*(\\d+)\\s*$/m.exec(raw);
      if (idleMatch) {
        const parsed = Number.parseInt(idleMatch[1], 10);
        if (Number.isFinite(parsed) && parsed >= 1) idleTimeoutMinutes = parsed;
      }

      const pruneMatch = /^\\s*auto_prune_consolidated\\s*:\\s*(true|false)\\s*$/m.exec(raw);
      if (pruneMatch) autoPruneConsolidated = pruneMatch[1] === 'true';

      const retentionMatch = /^\\s*retention_days\\s*:\\s*(\\d+)\\s*$/m.exec(raw);
      if (retentionMatch) {
        const parsed = Number.parseInt(retentionMatch[1], 10);
        if (Number.isFinite(parsed) && parsed >= 0) retentionDays = parsed;
      }

      const evalPrefMatch = /^\\s*eval_model_preference\\s*:\\s*(auto|support|decisions|agent)\\s*$/m.exec(raw);
      if (evalPrefMatch) evalModelPreference = evalPrefMatch[1] as EvalModelPreference;
    }
  }

  return {
    consolidationTrigger,
    pendingFactsThreshold,
    idleTimeoutMinutes,
    autoPruneConsolidated,
    retentionDays,
    evalModelPreference,
  };
}

export function getSessionKey(ctx: DotAgentsContext<Record<string, unknown>>): string {
  return ctx.session.conversationId ?? ctx.session.runId ?? 'default';
}
`;

export const LILKA_HOOKS_FRONTMATTER_HELPER = `export interface ParsedFrontmatter {
  readonly name: string;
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
    return { name: '', description: '', globs: [], triggers: [], requires: [], raw: {}, body: normalized.trim() };
  }
  const endMarker = normalized.indexOf('\\n---', 4);
  if (endMarker < 0) {
    return { name: '', description: '', globs: [], triggers: [], requires: [], raw: {}, body: normalized.trim() };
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
    name: typeof raw.name === 'string' ? raw.name : '',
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
import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ResolvedMemoryScope } from './_scopes';

export interface TextSearchMatch {
  readonly filePath: string;
  readonly lineNumber?: number;
  readonly line: string;
}

const SKIPPED_DIRS = new Set(['.git', 'node_modules', '.sdk']);
const RG_TIMEOUT_MS = 5_000;

export async function collectTextFiles(roots: readonly string[], excludedBasenames?: ReadonlySet<string>): Promise<string[]> {
  const collected: string[] = [];
  const walk = async (target: string, depth: number): Promise<void> => {
    if (depth > 8) return;
    const entries = await readdir(target, { withFileTypes: true }).catch(() => null);
    if (!entries) return;
    for (const entry of entries) {
      if (SKIPPED_DIRS.has(entry.name) || entry.name === '.env') continue;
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

function runProcess(binary: string, args: readonly string[]): Promise<{ ok: boolean; exitCode: number | string | null; stdout: string }> {
  return new Promise((resolvePromise) => {
    execFile(
      binary,
      [...args],
      {
        encoding: 'utf8',
        env: { ...process.env, LILKA_INTERNAL: '1', DOTAGENTS_INTERNAL: '1' },
        maxBuffer: 4 * 1024 * 1024,
        timeout: RG_TIMEOUT_MS,
      },
      (error, stdout) => {
        if (error) {
          const err = error as NodeJS.ErrnoException & { code?: number | string };
          resolvePromise({ ok: false, exitCode: err.code ?? null, stdout: String(stdout ?? '') });
          return;
        }
        resolvePromise({ ok: true, exitCode: 0, stdout: String(stdout ?? '') });
      },
    );
  });
}

export async function searchFixedTextWithRipgrepAsync(
  roots: readonly string[],
  needle: string,
  excludedGlobs: readonly string[] = [],
): Promise<string[] | null> {
  if (!needle.trim() || roots.length === 0) return [];
  const excludeArgs = ['!.git', '!node_modules', '!**/.env', ...excludedGlobs.map((glob) => \`!\${glob}\`)].flatMap((glob) => ['--glob', glob]);
  const rgResult = await runProcess('rg', [
    '--files-with-matches',
    '--fixed-strings',
    '--ignore-case',
    '--no-ignore',
    '--hidden',
    ...excludeArgs,
    '--',
    needle,
    ...roots,
  ]);
  if (rgResult.ok) {
    return rgResult.stdout
      .split(/\\r?\\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  if (rgResult.exitCode === 1 || rgResult.exitCode === '1') return [];

  const grepExclude = ['--exclude=.env', ...excludedGlobs.map((glob) => \`--exclude=\${glob}\`)];
  const grepResult = await runProcess('grep', ['-rliF', ...grepExclude, '--', needle, ...roots]);
  if (grepResult.ok) {
    return grepResult.stdout
      .split(/\\r?\\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  if (grepResult.exitCode === 1 || grepResult.exitCode === '1') return [];
  return null;
}

export async function searchDotAgentsText(
  scopes: readonly ResolvedMemoryScope[],
  query: string,
  options?: { maxResults?: number; fixedStrings?: boolean },
): Promise<TextSearchMatch[]> {
  const needle = query.trim();
  if (!needle) return [];
  const maxResults = options?.maxResults ?? 50;
  const targets: string[] = [];
  for (const scope of scopes) {
    for (const candidate of [scope.agentsMdPath, scope.factsRoot, scope.memoryRoot, scope.skillsRoot]) {
      const exists = await access(candidate)
        .then(() => true)
        .catch(() => false);
      if (exists) targets.push(candidate);
    }
  }
  if (targets.length === 0) return [];

  const rgArgs = [
    '--line-number',
    '--no-heading',
    '--with-filename',
    '--color',
    'never',
    '--ignore-case',
    '--no-ignore',
    '--hidden',
    ...(options?.fixedStrings === false ? [] : ['--fixed-strings']),
    '--glob',
    '!.git',
    '--glob',
    '!**/.env',
    '--glob',
    '*.{md,txt}',
    '--',
    needle,
    ...targets,
  ];
  const rg = await runProcess('rg', rgArgs);
  if (rg.ok || rg.exitCode === 1 || rg.exitCode === '1') {
    return parseSearchLines(rg.stdout, maxResults);
  }

  const grepFlags = options?.fixedStrings === false ? '-rnHi' : '-rnHiF';
  const grep = await runProcess('grep', [grepFlags, '--exclude=.env', '--include=*.md', '--include=*.txt', '--', needle, ...targets]);
  if (grep.ok || grep.exitCode === 1 || grep.exitCode === '1') {
    return parseSearchLines(grep.stdout, maxResults);
  }

  const lowerNeedle = needle.toLowerCase();
  const dirs = targets.filter((t) => !t.endsWith('.md'));
  const singleFiles = targets.filter((t) => t.endsWith('.md'));
  const files = new Set<string>([...singleFiles, ...(await collectTextFiles(dirs))]);
  const matches: TextSearchMatch[] = [];
  for (const filePath of files) {
    const content = await readFile(filePath, 'utf8').catch(() => null);
    if (!content) continue;
    const lines = content.split(/\\r?\\n/);
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].toLowerCase().includes(lowerNeedle)) {
        matches.push({ filePath, lineNumber: index + 1, line: lines[index].trim() });
        if (matches.length >= maxResults) return matches;
      }
    }
  }
  return matches;
}

function parseSearchLines(stdout: string, maxResults: number): TextSearchMatch[] {
  const results: TextSearchMatch[] = [];
  for (const raw of stdout.split(/\\r?\\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const match = /^(.+?):(\\d+):(.*)$/.exec(trimmed);
    if (!match) continue;
    results.push({
      filePath: match[1],
      lineNumber: Number.parseInt(match[2], 10),
      line: match[3].trim(),
    });
    if (results.length >= maxResults) break;
  }
  return results;
}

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
    .replace(/^-\\s*\\[\\d{2}:\\d{2}(?::\\d{2})?\\]\\s*/, '')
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

export function getSessionReadCount(sessionKey: string): number {
  return getStore().get(sessionKey)?.size ?? 0;
}
`;
