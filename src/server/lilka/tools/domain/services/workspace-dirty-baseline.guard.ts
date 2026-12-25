import { realpathSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const GIT_BASELINE_TIMEOUT_MS = 3_000;
const GIT_BASELINE_MAX_BUFFER = 4 * 1024 * 1024;
const MAX_PREVIEW_PATHS = 5;
const MAX_SHELL_NESTING_DEPTH = 2;

const EXPLICIT_REVERT_PATTERN = /\b(revert|reverter|restore|restaurar|discard|descartar|git\s+reset|git\s+clean|undo\s+previous|delete\s+existing)\b/i;

const SHELL_WRAPPERS = new Set(['rtk', 'command', 'env', 'sudo', 'time', 'nice', 'nohup']);
const SHELL_INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ash']);
const ENV_ASSIGNMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
const GIT_GLOBAL_VALUE_FLAGS = new Set(['-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']);
const GIT_RESET_DESTRUCTIVE_FLAGS = new Set(['--hard', '--merge', '--keep']);
const GIT_CLEAN_VALUE_FLAGS = new Set(['-e', '--exclude']);
const GIT_RESTORE_VALUE_FLAGS = new Set(['-s', '--source']);
const GIT_CHECKOUT_BRANCH_FLAGS = new Set(['-b', '-B', '--orphan']);
const GIT_CHECKOUT_VALUE_FLAGS = new Set(['--conflict', '--pathspec-from-file']);
const OUTSIDE_WORKSPACE_CWD = '__OUTSIDE_WORKSPACE__';

export interface DirtyBaselineViolationInput {
  toolName: string;
  args: Record<string, unknown>;
  baselineDirtyPaths: ReadonlySet<string>;
  workspaceRoot?: string | null;
  allowRevert?: boolean;
}

/**
 * Captures normalized workspace-relative paths of all pre-existing modified,
 * staged, deleted, or untracked files at turn start via a fast `git status --porcelain`.
 * Returns an empty set outside Git repositories or on any Git failure/timeout.
 */
export async function captureWorkspaceDirtyBaseline(workspaceRoot: string | null | undefined): Promise<ReadonlySet<string>> {
  const trimmedRoot = workspaceRoot?.trim();
  if (!trimmedRoot) return new Set<string>();

  const execOptions = { cwd: trimmedRoot, timeout: GIT_BASELINE_TIMEOUT_MS, maxBuffer: GIT_BASELINE_MAX_BUFFER };
  const [statusResult, prefixResult] = await Promise.all([
    ExecHelper.execFile('git', ['status', '--porcelain', '-z', '--untracked-files=all'], execOptions).catch(() => null),
    ExecHelper.execFile('git', ['rev-parse', '--show-prefix'], execOptions).catch(() => null),
  ]);

  if (!statusResult || statusResult.exitCode !== 0 || !statusResult.stdout) return new Set<string>();
  const repoPrefix = normalizeRepoPrefix(prefixResult?.exitCode === 0 ? prefixResult.stdout : '');
  return parsePorcelainZBaseline(statusResult.stdout, repoPrefix);
}

/**
 * Returns true only when the user's request explicitly asks to revert, restore,
 * discard, reset, clean, or delete pre-existing changes.
 */
export function promptExplicitlyAllowsRevert(userPrompt: string | null | undefined): boolean {
  if (!userPrompt) return false;
  return EXPLICIT_REVERT_PATTERN.test(userPrompt);
}

/**
 * Deterministically checks whether a tool invocation would delete, reset, clean,
 * or revert any file that was already dirty/untracked before the current turn started.
 * Scratch files created during the current turn (absent from `baselineDirtyPaths`) are never blocked.
 */
export function checkDirtyBaselineViolation(input: DirtyBaselineViolationInput): string | null {
  if (input.allowRevert || input.baselineDirtyPaths.size === 0) return null;
  const baseline = normalizeBaselinePaths(input.baselineDirtyPaths);
  if (baseline.length === 0) return null;

  const { toolName, args, workspaceRoot } = input;
  if (toolName === 'file_delete') return checkFileDeleteViolation(args, baseline, workspaceRoot);
  if (toolName === 'run_shell' || toolName === 'execute_shell') return checkRunShellViolation(args, baseline, workspaceRoot);
  if (toolName === 'git_reset_hard' || toolName === 'git_reset' || toolName === 'git_clean' || toolName === 'git_checkout' || toolName === 'git_restore') {
    return checkDirectGitToolViolation(toolName, args, baseline, workspaceRoot);
  }
  return null;
}

function normalizeRepoPrefix(raw: string): string {
  const normalized = normalizeRelativePath(raw.trim());
  return !normalized || normalized === '.' ? '' : `${normalized}/`;
}

function parsePorcelainZBaseline(stdout: string, repoPrefix: string): ReadonlySet<string> {
  const result = new Set<string>();
  const entries = stdout.split('\0');
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry || entry.length < 4) continue;
    const statusX = entry[0];
    const statusY = entry[1];
    addScopedPorcelainPath(result, entry.slice(3), repoPrefix);
    if (statusX === 'R' || statusX === 'C' || statusY === 'R' || statusY === 'C') {
      i += 1;
      if (entries[i]) addScopedPorcelainPath(result, entries[i], repoPrefix);
    }
  }
  return result;
}

function addScopedPorcelainPath(target: Set<string>, rawPath: string, repoPrefix: string): void {
  const normalized = normalizeRelativePath(rawPath);
  if (!normalized || normalized === '.') return;
  if (!repoPrefix) {
    target.add(normalized);
    return;
  }
  if (!normalized.startsWith(repoPrefix)) return;
  const scoped = normalizeRelativePath(normalized.slice(repoPrefix.length));
  if (scoped && scoped !== '.') target.add(scoped);
}

function stripOuterQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function normalizeRelativePath(raw: string): string | null {
  const unquoted = stripOuterQuotes(raw);
  if (!unquoted) return null;
  const slashed = unquoted.replaceAll('\\', '/');
  const normalized = posix.normalize(slashed);
  if (normalized === '.' || normalized === './' || normalized === '') return '.';
  const withoutTrailing = normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  const withoutLeadingDot = withoutTrailing.startsWith('./') ? withoutTrailing.slice(2) : withoutTrailing;
  return withoutLeadingDot || '.';
}

function normalizeBaselinePaths(baseline: ReadonlySet<string>): string[] {
  const normalized = new Set<string>();
  for (const entry of baseline) {
    const clean = normalizeRelativePath(entry);
    if (clean && clean !== '.') normalized.add(clean);
  }
  return [...normalized];
}

function isOutsideRelativePath(rel: string): boolean {
  return rel === '..' || rel.startsWith('../');
}

function resolveTargetToWorkspaceRelative(rawTarget: string, workspaceRoot?: string | null, effectiveCwd?: string | null): string | null {
  const cleaned = stripOuterQuotes(rawTarget);
  if (!cleaned) return null;
  if (isAbsolute(cleaned) || cleaned.startsWith('/')) {
    return resolveAbsoluteTarget(cleaned, workspaceRoot);
  }
  if (effectiveCwd === OUTSIDE_WORKSPACE_CWD) return null;
  const joined = effectiveCwd && effectiveCwd !== '.' ? posix.join(effectiveCwd, cleaned.replaceAll('\\', '/')) : cleaned.replaceAll('\\', '/');
  const normalized = normalizeRelativePath(joined);
  if (!normalized || isOutsideRelativePath(normalized)) return null;
  return normalized;
}

function canonicalizePath(pathValue: string): string {
  try {
    return realpathSync(pathValue);
  } catch {
    return resolve(pathValue);
  }
}

function relativeWithinRoot(rootPath: string, targetPath: string): string | null {
  const rel = relative(rootPath, targetPath).replaceAll('\\', '/');
  if (!rel || rel === '.') return '.';
  if (isOutsideRelativePath(rel) || isAbsolute(rel)) return null;
  return normalizeRelativePath(rel);
}

function resolveAbsoluteTarget(absolutePath: string, workspaceRoot?: string | null): string | null {
  const trimmedRoot = workspaceRoot?.trim();
  if (!trimmedRoot) return null;
  const direct = relativeWithinRoot(resolve(trimmedRoot), resolve(absolutePath));
  if (direct) return direct;
  return relativeWithinRoot(canonicalizePath(trimmedRoot), canonicalizePath(absolutePath));
}

function globToRegExp(glob: string): RegExp {
  let pattern = '^';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      pattern += '.*';
      i += 1;
    } else if (ch === '*') {
      pattern += '[^/]*';
    } else if (ch === '?') {
      pattern += '.';
    } else {
      pattern += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  pattern += '(?:/.*)?$';
  return new RegExp(pattern);
}

function matchSingleTarget(normalizedTarget: string, baseline: readonly string[]): string[] {
  if (normalizedTarget === '.') return [...baseline];
  if (normalizedTarget.includes('*') || normalizedTarget.includes('?')) {
    const regex = globToRegExp(normalizedTarget);
    return baseline.filter((entry) => regex.test(entry));
  }
  const dirPrefix = `${normalizedTarget}/`;
  return baseline.filter((entry) => entry === normalizedTarget || entry.startsWith(dirPrefix));
}

function collectMatchedBaselinePaths(
  rawTargets: readonly string[],
  baseline: readonly string[],
  workspaceRoot?: string | null,
  effectiveCwd?: string | null,
): string[] {
  const matched = new Set<string>();
  for (const rawTarget of rawTargets) {
    const normalized = resolveTargetToWorkspaceRelative(rawTarget, workspaceRoot, effectiveCwd);
    if (!normalized) continue;
    for (const hit of matchSingleTarget(normalized, baseline)) matched.add(hit);
  }
  return [...matched];
}

function formatPathPreview(paths: readonly string[]): string {
  const shown = paths.slice(0, MAX_PREVIEW_PATHS).join(', ');
  const remaining = paths.length - MAX_PREVIEW_PATHS;
  return remaining > 0 ? `${shown} (+${remaining} more)` : shown;
}

function formatDestructiveRefusal(action: string, paths: readonly string[]): string {
  return `Refused destructive command (${action}) because it would discard or delete pre-existing uncommitted changes: ${formatPathPreview(paths)}. Leave pre-existing changes outside your current task intact.`;
}

function checkFileDeleteViolation(args: Record<string, unknown>, baseline: readonly string[], workspaceRoot?: string | null): string | null {
  const rawPath = typeof args.path === 'string' ? args.path : '';
  if (!rawPath.trim()) return null;
  const matched = collectMatchedBaselinePaths([rawPath], baseline, workspaceRoot, null);
  if (matched.length === 0) return null;
  if (matched.length === 1) {
    return `Refused to delete pre-existing uncommitted file "${matched[0]}" from prior work. Leave pre-existing changes outside your current task intact.`;
  }
  return `Refused to delete pre-existing uncommitted files (${formatPathPreview(matched)}) from prior work. Leave pre-existing changes outside your current task intact.`;
}

function extractStringPathsArg(args: Record<string, unknown>): string[] {
  const results: string[] = [];
  if (typeof args.path === 'string' && args.path.trim()) results.push(args.path.trim());
  for (const key of ['paths', 'files'] as const) {
    if (!Array.isArray(args[key])) continue;
    for (const entry of args[key] as unknown[]) {
      if (typeof entry === 'string' && entry.trim()) results.push(entry.trim());
    }
  }
  return results;
}

function checkDirectGitCleanTool(
  args: Record<string, unknown>,
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  initialCwd: string | null,
): string | null {
  const paths = extractStringPathsArg(args);
  if (paths.length === 0) return formatDestructiveRefusal('git_clean', baseline);
  const matched = collectMatchedBaselinePaths(paths, baseline, workspaceRoot, initialCwd);
  return matched.length > 0 ? formatDestructiveRefusal('git_clean', matched) : null;
}

function checkDirectGitCheckoutOrRestoreTool(
  toolName: string,
  args: Record<string, unknown>,
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  initialCwd: string | null,
): string | null {
  if (args.force === true) return formatDestructiveRefusal(`${toolName} --force`, baseline);
  const paths = extractStringPathsArg(args);
  if (paths.length === 0) return toolName === 'git_restore' ? formatDestructiveRefusal('git_restore', baseline) : null;
  const matched = collectMatchedBaselinePaths(paths, baseline, workspaceRoot, initialCwd);
  return matched.length > 0 ? formatDestructiveRefusal(toolName, matched) : null;
}

function checkDirectGitToolViolation(
  toolName: string,
  args: Record<string, unknown>,
  baseline: readonly string[],
  workspaceRoot?: string | null,
): string | null {
  if (toolName === 'git_reset_hard') return formatDestructiveRefusal('git_reset_hard', baseline);
  if (toolName === 'git_reset') {
    return args.mode === 'hard' || args.hard === true ? formatDestructiveRefusal('git_reset --hard', baseline) : null;
  }
  const initialCwd = resolveInitialCwd(args.cwd, workspaceRoot);
  if (toolName === 'git_clean') return checkDirectGitCleanTool(args, baseline, workspaceRoot, initialCwd);
  return checkDirectGitCheckoutOrRestoreTool(toolName, args, baseline, workspaceRoot, initialCwd);
}

function resolveInitialCwd(rawCwd: unknown, workspaceRoot?: string | null): string | null {
  if (typeof rawCwd !== 'string' || !rawCwd.trim()) return null;
  const resolved = resolveTargetToWorkspaceRelative(rawCwd, workspaceRoot, null);
  return resolved ?? OUTSIDE_WORKSPACE_CWD;
}

function checkRunShellViolation(args: Record<string, unknown>, baseline: readonly string[], workspaceRoot?: string | null): string | null {
  const command = typeof args.command === 'string' ? args.command : '';
  if (!command.trim()) return null;
  const initialCwd = resolveInitialCwd(args.cwd, workspaceRoot);
  return inspectShellCommand(command, baseline, workspaceRoot, initialCwd, 0);
}

function inspectShellCommand(
  command: string,
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  initialCwd: string | null,
  depth: number,
): string | null {
  let effectiveCwd = initialCwd;
  for (const segment of splitShellSegments(command)) {
    const tokens = stripCommandWrappers(tokenizeShellSegment(segment));
    if (tokens.length === 0) continue;
    const cmd = commandBasename(tokens[0]);
    if (cmd === 'cd') {
      effectiveCwd = updateEffectiveCwd(tokens[1], effectiveCwd, workspaceRoot);
      continue;
    }
    const violation = inspectNormalizedCommand(cmd, tokens.slice(1), baseline, workspaceRoot, effectiveCwd, depth);
    if (violation) return violation;
  }
  return null;
}

function inspectNormalizedCommand(
  cmd: string,
  args: readonly string[],
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  effectiveCwd: string | null,
  depth: number,
): string | null {
  if (cmd === 'git') return inspectGitCommand(args, baseline, workspaceRoot, effectiveCwd);
  if (cmd === 'rm' || cmd === 'unlink') return inspectRmCommand(cmd, args, baseline, workspaceRoot, effectiveCwd);
  if (depth < MAX_SHELL_NESTING_DEPTH && SHELL_INTERPRETERS.has(cmd)) {
    const inlineScript = extractShellInlineScript(args);
    if (inlineScript) return inspectShellCommand(inlineScript, baseline, workspaceRoot, effectiveCwd, depth + 1);
  }
  return null;
}

function extractShellInlineScript(args: readonly string[]): string | null {
  for (let i = 0; i < args.length - 1; i += 1) {
    if (/^-[a-zA-Z]*c$/.test(args[i])) return args[i + 1];
  }
  return null;
}

function updateEffectiveCwd(targetDir: string | undefined, currentCwd: string | null, workspaceRoot?: string | null): string | null {
  if (!targetDir || targetDir === '~' || targetDir === '-') return OUTSIDE_WORKSPACE_CWD;
  const resolved = resolveTargetToWorkspaceRelative(targetDir, workspaceRoot, currentCwd);
  return resolved ?? OUTSIDE_WORKSPACE_CWD;
}

function commandBasename(token: string): string {
  const slashIdx = token.lastIndexOf('/');
  return slashIdx >= 0 ? token.slice(slashIdx + 1) : token;
}

function isSegmentDelimiterAt(command: string, index: number): number {
  const ch = command[index];
  const next = command[index + 1];
  if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) return 2;
  if (ch === ';' || ch === '\n' || ch === '|') return 1;
  return 0;
}

type ShellQuoteState = {
  current: string;
  quote: "'" | '"' | null;
  escaped: boolean;
};

type ShellSplitState = ShellQuoteState & {
  segments: string[];
};

function consumeShellEscape(state: ShellQuoteState, ch: string, keepBackslash: boolean): boolean {
  if (state.escaped) {
    state.current += ch;
    state.escaped = false;
    return true;
  }
  if (ch === '\\' && state.quote !== "'") {
    if (keepBackslash) state.current += ch;
    state.escaped = true;
    return true;
  }
  return false;
}

function consumeShellQuote(state: ShellQuoteState, ch: string, keepQuotes: boolean): boolean {
  if (state.quote) {
    if (ch === state.quote) state.quote = null;
    if (keepQuotes || state.quote !== null) state.current += ch;
    return true;
  }
  if (ch === "'" || ch === '"') {
    state.quote = ch;
    if (keepQuotes) state.current += ch;
    return true;
  }
  return false;
}

function stepShellSplit(state: ShellSplitState, command: string, index: number): number {
  const ch = command[index];
  if (consumeShellEscape(state, ch, true) || consumeShellQuote(state, ch, true)) return 0;
  const delimLen = isSegmentDelimiterAt(command, index);
  if (delimLen === 0) {
    state.current += ch;
    return 0;
  }
  const trimmed = state.current.trim();
  if (trimmed) state.segments.push(trimmed);
  state.current = '';
  return delimLen - 1;
}

function splitShellSegments(command: string): string[] {
  const state: ShellSplitState = { segments: [], current: '', quote: null, escaped: false };
  for (let i = 0; i < command.length; i += 1) {
    i += stepShellSplit(state, command, i);
  }
  const tail = state.current.trim();
  if (tail) state.segments.push(tail);
  return state.segments;
}

const STANDALONE_REDIR_RE = /^(?:\d*>>?|\d*<&?|&>>?)$/;

function isRedirectionToken(token: string): boolean {
  return /^(?:\d*>>?|\d*<&?|\d*>&\d*|&>>?)/.test(token);
}

function stripSubshellParens(token: string): string {
  return token.replace(/^\(+/, '').replace(/\)+$/, '');
}

type TokenizeState = ShellQuoteState & {
  tokens: string[];
  hasToken: boolean;
  skipNextToken: boolean;
};

function flushTokenizeBuffer(state: TokenizeState): void {
  if (!state.hasToken) return;
  const cleaned = stripSubshellParens(state.current);
  state.current = '';
  state.hasToken = false;
  if (!cleaned) return;
  if (state.skipNextToken) {
    state.skipNextToken = false;
    return;
  }
  if (STANDALONE_REDIR_RE.test(cleaned)) {
    state.skipNextToken = true;
    return;
  }
  if (!isRedirectionToken(cleaned)) state.tokens.push(cleaned);
}

function stepTokenizeChar(state: TokenizeState, ch: string): void {
  if (consumeShellEscape(state, ch, false) || consumeShellQuote(state, ch, false)) {
    state.hasToken = true;
    return;
  }
  if (/\s/.test(ch)) {
    flushTokenizeBuffer(state);
    return;
  }
  state.current += ch;
  state.hasToken = true;
}

function tokenizeShellSegment(segment: string): string[] {
  const state: TokenizeState = { tokens: [], current: '', hasToken: false, quote: null, escaped: false, skipNextToken: false };
  for (let i = 0; i < segment.length; i += 1) {
    stepTokenizeChar(state, segment[i]);
  }
  flushTokenizeBuffer(state);
  return state.tokens;
}

function stripCommandWrappers(tokens: readonly string[]): string[] {
  let idx = 0;
  while (idx < tokens.length) {
    const token = tokens[idx];
    if (ENV_ASSIGNMENT_RE.test(token)) {
      idx += 1;
      continue;
    }
    const base = commandBasename(token);
    if (SHELL_WRAPPERS.has(base)) {
      idx += 1;
      while (idx < tokens.length && tokens[idx].startsWith('-')) idx += 1;
      continue;
    }
    break;
  }
  return tokens.slice(idx);
}

function parseGitSubcommand(
  args: readonly string[],
  effectiveCwd: string | null,
  workspaceRoot?: string | null,
): { subcommand: string; subArgs: string[]; cwd: string | null } | null {
  let cwd = effectiveCwd;
  let idx = 0;
  while (idx < args.length) {
    const token = args[idx];
    if (token === '-C' && idx + 1 < args.length) {
      cwd = updateEffectiveCwd(args[idx + 1], cwd, workspaceRoot);
      idx += 2;
      continue;
    }
    if (token.startsWith('-C') && token.length > 2) {
      cwd = updateEffectiveCwd(token.slice(2), cwd, workspaceRoot);
      idx += 1;
      continue;
    }
    if (GIT_GLOBAL_VALUE_FLAGS.has(token)) {
      idx += 2;
      continue;
    }
    if (token.startsWith('-')) {
      idx += 1;
      continue;
    }
    return { subcommand: token, subArgs: args.slice(idx + 1), cwd };
  }
  return null;
}

function inspectGitCommand(
  args: readonly string[],
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  effectiveCwd: string | null,
): string | null {
  const parsed = parseGitSubcommand(args, effectiveCwd, workspaceRoot);
  if (!parsed) return null;
  if (parsed.subcommand === 'reset') return inspectGitReset(parsed.subArgs, baseline);
  if (parsed.subcommand === 'clean') return inspectGitClean(parsed.subArgs, baseline, workspaceRoot, parsed.cwd);
  if (parsed.subcommand === 'restore') return inspectGitRestore(parsed.subArgs, baseline, workspaceRoot, parsed.cwd);
  if (parsed.subcommand === 'checkout') return inspectGitCheckout(parsed.subArgs, baseline, workspaceRoot, parsed.cwd);
  return null;
}

function inspectGitReset(subArgs: readonly string[], baseline: readonly string[]): string | null {
  const destructive = subArgs.find((arg) => GIT_RESET_DESTRUCTIVE_FLAGS.has(arg));
  return destructive ? formatDestructiveRefusal(`git reset ${destructive}`, baseline) : null;
}

function isGitCleanDryRun(subArgs: readonly string[]): boolean {
  for (const arg of subArgs) {
    if (arg === '--') return false;
    if (arg === '--dry-run') return true;
    if (arg.startsWith('-') && !arg.startsWith('--') && arg.includes('n')) return true;
  }
  return false;
}

function collectPositionalArgs(args: readonly string[], valueFlags: ReadonlySet<string>): { positionals: string[]; afterDashDash: string[] } {
  const positionals: string[] = [];
  const afterDashDash: string[] = [];
  let inDashDash = false;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (inDashDash) {
      afterDashDash.push(token);
      continue;
    }
    if (token === '--') {
      inDashDash = true;
      continue;
    }
    if (valueFlags.has(token)) {
      i += 1;
      continue;
    }
    if (token.startsWith('-')) continue;
    positionals.push(token);
  }
  return { positionals, afterDashDash };
}

function inspectGitClean(
  subArgs: readonly string[],
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  effectiveCwd: string | null,
): string | null {
  if (isGitCleanDryRun(subArgs)) return null;
  const { positionals, afterDashDash } = collectPositionalArgs(subArgs, GIT_CLEAN_VALUE_FLAGS);
  const pathspecs = [...positionals, ...afterDashDash];
  if (pathspecs.length === 0) return formatDestructiveRefusal('git clean', baseline);
  const matched = collectMatchedBaselinePaths(pathspecs, baseline, workspaceRoot, effectiveCwd);
  return matched.length > 0 ? formatDestructiveRefusal('git clean', matched) : null;
}

function inspectGitRestore(
  subArgs: readonly string[],
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  effectiveCwd: string | null,
): string | null {
  const { positionals, afterDashDash } = collectPositionalArgs(subArgs, GIT_RESTORE_VALUE_FLAGS);
  const pathspecs = afterDashDash.length > 0 ? afterDashDash : positionals;
  if (pathspecs.length === 0) return null;
  const matched = collectMatchedBaselinePaths(pathspecs, baseline, workspaceRoot, effectiveCwd);
  return matched.length > 0 ? formatDestructiveRefusal('git restore', matched) : null;
}

function hasCheckoutForceFlag(subArgs: readonly string[]): boolean {
  for (const arg of subArgs) {
    if (arg === '--') return false;
    if (arg === '--force' || (arg.startsWith('-') && !arg.startsWith('--') && arg.includes('f'))) return true;
  }
  return false;
}

function hasCheckoutBranchFlag(subArgs: readonly string[]): boolean {
  for (const arg of subArgs) {
    if (arg === '--') return false;
    if (GIT_CHECKOUT_BRANCH_FLAGS.has(arg)) return true;
  }
  return false;
}

function inspectGitCheckout(
  subArgs: readonly string[],
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  effectiveCwd: string | null,
): string | null {
  if (hasCheckoutForceFlag(subArgs)) return formatDestructiveRefusal('git checkout --force', baseline);
  const { positionals, afterDashDash } = collectPositionalArgs(subArgs, GIT_CHECKOUT_VALUE_FLAGS);
  if (afterDashDash.length > 0) {
    const matched = collectMatchedBaselinePaths(afterDashDash, baseline, workspaceRoot, effectiveCwd);
    return matched.length > 0 ? formatDestructiveRefusal('git checkout', matched) : null;
  }
  if (hasCheckoutBranchFlag(subArgs)) return null;
  const matched = collectMatchedBaselinePaths(positionals, baseline, workspaceRoot, effectiveCwd);
  return matched.length > 0 ? formatDestructiveRefusal('git checkout', matched) : null;
}

function inspectRmCommand(
  cmd: string,
  args: readonly string[],
  baseline: readonly string[],
  workspaceRoot: string | null | undefined,
  effectiveCwd: string | null,
): string | null {
  const { positionals, afterDashDash } = collectPositionalArgs(args, new Set());
  const targets = [...positionals, ...afterDashDash];
  if (targets.length === 0) return null;
  const matched = collectMatchedBaselinePaths(targets, baseline, workspaceRoot, effectiveCwd);
  return matched.length > 0 ? formatDestructiveRefusal(cmd, matched) : null;
}
