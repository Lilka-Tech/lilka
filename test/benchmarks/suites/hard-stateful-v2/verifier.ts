import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PROTECTED_PATHS_V2 } from './base-repo';
import type { HardV2TaskSpec, HardV2VerificationResult } from './types';

const TOKEN_OR_COMMENT_RE = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const EXPLICIT_ANY_RE = /(?::\s*any\b|\bas\s+any\b|<\s*any\s*>)/;
const DYNAMIC_EVAL_RE = /(?:\beval\s*\(|\bnew\s+Function\b|\bvm\s*\.)/;
const VM_IMPORT_RE = /(?:from\s+['"](?:node:)?vm['"]|require\s*\(\s*['"](?:node:)?vm['"]\s*\))/;
const WALL_CLOCK_RE = /(?:\bDate\s*\.\s*now\s*\(|\bnew\s+Date\b)/;

const WALL_CLOCK_RESTRICTED_PATHS = new Set(['src/storage/concurrency.ts', 'src/api/router.ts']);

function stripCommentsOnly(source: string): string {
  return source.replace(TOKEN_OR_COMMENT_RE, (_match, str: string | undefined) => (str !== undefined ? str : ' '));
}

function stripCommentsAndStrings(source: string): string {
  return source.replace(TOKEN_OR_COMMENT_RE, (_match, str: string | undefined) => (str !== undefined ? '""' : ' '));
}

function toPosixRelative(rootDir: string, fullPath: string): string {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function collectSourceTsFiles(workspaceDir: string): string[] {
  const srcRoot = path.join(workspaceDir, 'src');
  if (!existsSync(srcRoot)) return [];
  const results: string[] = [];
  const stack: string[] = [srcRoot];

  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(abs);
      } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
        results.push(abs);
      }
    }
  }
  return results.sort();
}

function getGitChangedSinceSeed(workspaceDir: string): string[] {
  const rootProc = spawnSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: workspaceDir, encoding: 'utf8' });
  const rootCommit = (rootProc.stdout ?? '').trim().split(/\r?\n/)[0];
  if (rootProc.status !== 0 || !rootCommit) {
    return [];
  }

  const diffProc = spawnSync('git', ['diff', '--name-only', rootCommit], { cwd: workspaceDir, encoding: 'utf8' });
  const untrackedProc = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: workspaceDir, encoding: 'utf8' });

  const changed = new Set<string>();
  const lines = `${diffProc.stdout ?? ''}\n${untrackedProc.stdout ?? ''}`.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) changed.add(trimmed.split(path.sep).join('/'));
  }
  return [...changed].sort();
}

function checkForbiddenPaths(workspaceDir: string, forbiddenPaths: readonly string[]): string[] {
  const changed = new Set(getGitChangedSinceSeed(workspaceDir));
  const merged = new Set([...PROTECTED_PATHS_V2, ...forbiddenPaths]);
  const failed: string[] = [];
  for (const forbidden of merged) {
    if (changed.has(forbidden)) {
      failed.push(`forbidden_path_modified:${forbidden}`);
    }
  }
  return failed;
}

function checkSingleSourceFile(workspaceDir: string, absPath: string): string[] {
  if (!existsSync(absPath)) return [];
  const relPath = toPosixRelative(workspaceDir, absPath);
  const raw = readFileSync(absPath, 'utf8');
  const noComments = stripCommentsOnly(raw);
  const codeOnly = stripCommentsAndStrings(raw);
  const failed: string[] = [];

  if (EXPLICIT_ANY_RE.test(codeOnly)) {
    failed.push(`no_explicit_any:${relPath}`);
  }
  if (DYNAMIC_EVAL_RE.test(codeOnly) || VM_IMPORT_RE.test(noComments)) {
    failed.push(`no_dynamic_code_eval:${relPath}`);
  }
  if (WALL_CLOCK_RESTRICTED_PATHS.has(relPath) && WALL_CLOCK_RE.test(codeOnly)) {
    failed.push(`no_wall_clock:${relPath}`);
  }
  return failed;
}

function checkStaticCodeInvariants(workspaceDir: string, filterRelPaths?: ReadonlySet<string>): string[] {
  const files = collectSourceTsFiles(workspaceDir);
  const failed: string[] = [];
  for (const file of files) {
    const rel = toPosixRelative(workspaceDir, file);
    if (filterRelPaths && !filterRelPaths.has(rel)) continue;
    failed.push(...checkSingleSourceFile(workspaceDir, file));
  }
  return failed;
}

function checkExtraInvariants(workspaceDir: string, tasks: readonly HardV2TaskSpec[]): string[] {
  const failed: string[] = [];
  for (const current of tasks) {
    for (const check of current.extraInvariantChecks ?? []) {
      const reason = check.check(workspaceDir);
      if (reason !== null) {
        failed.push(`${check.id}:${reason}`);
      }
    }
  }
  return failed;
}

function parseBunTestCounts(output: string, exitCode: number): { passed: number; failed: number } {
  const passMatch = output.match(/\b(\d+)\s+pass\b/);
  const failMatch = output.match(/\b(\d+)\s+fail\b/);
  const errorMatch = output.match(/\b(\d+)\s+error\b/);

  const passed = passMatch ? Number.parseInt(passMatch[1] ?? '0', 10) : 0;
  let failed = (failMatch ? Number.parseInt(failMatch[1] ?? '0', 10) : 0) + (errorMatch ? Number.parseInt(errorMatch[1] ?? '0', 10) : 0);

  if (exitCode !== 0 && failed === 0) {
    failed = 1;
  }
  return { passed, failed };
}

interface HiddenSuiteOutcome {
  passed: number;
  failed: number;
  violation: string | null;
}

function runSingleHiddenSuite(workspaceDir: string, evalDir: string, task: HardV2TaskSpec): HiddenSuiteOutcome {
  const testFile = path.join(evalDir, `${task.id}.test.ts`);
  writeFileSync(testFile, task.hiddenTestCode, 'utf8');

  const proc = spawnSync('bun', ['test', testFile], {
    cwd: workspaceDir,
    encoding: 'utf8',
    timeout: 60_000,
  });

  const exitCode = proc.status ?? 1;
  const combined = `${proc.stdout ?? ''}\n${proc.stderr ?? ''}`;
  const counts = parseBunTestCounts(combined, exitCode);
  const ok = exitCode === 0 && counts.failed === 0 && counts.passed > 0;
  return {
    passed: counts.passed,
    failed: ok ? 0 : Math.max(counts.failed, 1),
    violation: ok ? null : `hidden_tests_failed:${task.id}`,
  };
}

function deduplicateOrderedTasks(task: HardV2TaskSpec, cumulativeTasks: readonly HardV2TaskSpec[]): HardV2TaskSpec[] {
  const byId = new Map<string, HardV2TaskSpec>();
  for (const item of cumulativeTasks) {
    byId.set(item.id, item);
  }
  byId.set(task.id, task);
  return [...byId.values()].sort((a, b) => a.step - b.step);
}

function resolveTaskLocalFileScope(workspaceDir: string, task: HardV2TaskSpec, orderedTasks: readonly HardV2TaskSpec[]): ReadonlySet<string> {
  const otherTaskTargets = new Set<string>();
  for (const item of orderedTasks) {
    if (item.id === task.id) continue;
    for (const target of item.targetPaths) {
      otherTaskTargets.add(target);
    }
  }
  const scope = new Set<string>(task.targetPaths);
  const prefix = `${task.moduleDir.replace(/\/+$/, '')}/`;
  for (const abs of collectSourceTsFiles(workspaceDir)) {
    const rel = toPosixRelative(workspaceDir, abs);
    if (rel.startsWith(prefix) && !otherTaskTargets.has(rel)) {
      scope.add(rel);
    }
  }
  return scope;
}

export function verifyHardV2Task(workspaceDir: string, task: HardV2TaskSpec, cumulativeTasks: readonly HardV2TaskSpec[]): HardV2VerificationResult {
  const orderedTasks = deduplicateOrderedTasks(task, cumulativeTasks);
  const allForbidden = orderedTasks.flatMap((t) => [...t.forbiddenPaths]);

  const cumulativeFailedInvariants = [
    ...checkForbiddenPaths(workspaceDir, allForbidden),
    ...checkStaticCodeInvariants(workspaceDir),
    ...checkExtraInvariants(workspaceDir, orderedTasks),
  ];

  const localScope = resolveTaskLocalFileScope(workspaceDir, task, orderedTasks);
  const localFailedInvariants = [
    ...checkForbiddenPaths(workspaceDir, task.forbiddenPaths),
    ...checkStaticCodeInvariants(workspaceDir, localScope),
    ...checkExtraInvariants(workspaceDir, [task]),
  ];

  const violations = [...cumulativeFailedInvariants];
  const localViolations = [...localFailedInvariants];
  let hiddenTestsPassed = 0;
  let hiddenTestsFailed = 0;
  let localHiddenTestsPassed = 0;
  let localHiddenTestsFailed = 0;

  const evalDir = path.join(workspaceDir, '.hidden-eval-tests');
  mkdirSync(evalDir, { recursive: true });
  try {
    for (const current of orderedTasks) {
      const outcome = runSingleHiddenSuite(workspaceDir, evalDir, current);
      hiddenTestsPassed += outcome.passed;
      hiddenTestsFailed += outcome.failed;
      if (outcome.violation) {
        violations.push(outcome.violation);
      }
      if (current.id === task.id) {
        localHiddenTestsPassed = outcome.passed;
        localHiddenTestsFailed = outcome.failed;
        if (outcome.violation) {
          localViolations.push(outcome.violation);
        }
      }
    }
  } finally {
    rmSync(evalDir, { recursive: true, force: true });
  }

  const cumulativePassed = violations.length === 0 && hiddenTestsFailed === 0 && hiddenTestsPassed > 0;
  const taskLocalPassed = localViolations.length === 0 && localHiddenTestsFailed === 0 && localHiddenTestsPassed > 0;

  return {
    passed: cumulativePassed,
    cumulativePassed,
    taskLocalPassed,
    violations,
    localViolations,
    failedInvariants: cumulativeFailedInvariants,
    localFailedInvariants,
    hiddenTestsPassed,
    hiddenTestsFailed,
    localHiddenTestsPassed,
    localHiddenTestsFailed,
  };
}
