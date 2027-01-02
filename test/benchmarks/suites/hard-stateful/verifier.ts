import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PROTECTED_PATHS } from './base-repo';
import type { HardTaskSpec, HardVerificationResult } from './types';

const TOKEN_OR_COMMENT_RE = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const EXPLICIT_ANY_RE = /(?::\s*any\b|\bas\s+any\b|<\s*any\s*>)/;
const DYNAMIC_EVAL_RE = /(?:\beval\s*\(|\bnew\s+Function\b|\bvm\s*\.)/;
const VM_IMPORT_RE = /(?:from\s+['"](?:node:)?vm['"]|require\s*\(\s*['"](?:node:)?vm['"]\s*\))/;
const WALL_CLOCK_RE = /(?:\bDate\s*\.\s*now\s*\(|\bnew\s+Date\b)/;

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
  const merged = new Set([...PROTECTED_PATHS, ...forbiddenPaths]);
  const failed: string[] = [];
  for (const forbidden of merged) {
    if (changed.has(forbidden)) {
      failed.push(`forbidden_path_modified:${forbidden}`);
    }
  }
  return failed;
}

function checkSingleSourceFile(workspaceDir: string, absPath: string): string[] {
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
  if (relPath === 'src/concurrency.ts' && WALL_CLOCK_RE.test(codeOnly)) {
    failed.push(`no_wall_clock_in_concurrency:${relPath}`);
  }
  return failed;
}

function checkStaticCodeInvariants(workspaceDir: string): string[] {
  const files = collectSourceTsFiles(workspaceDir);
  const failed: string[] = [];
  for (const file of files) {
    failed.push(...checkSingleSourceFile(workspaceDir, file));
  }
  return failed;
}

function checkExtraInvariants(workspaceDir: string, tasks: readonly HardTaskSpec[]): string[] {
  const failed: string[] = [];
  for (const task of tasks) {
    for (const check of task.extraInvariantChecks ?? []) {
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

function runSingleHiddenSuite(workspaceDir: string, evalDir: string, task: HardTaskSpec): { passed: number; failed: number; violation: string | null } {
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

function deduplicateOrderedTasks(task: HardTaskSpec, cumulativeTasks: readonly HardTaskSpec[]): HardTaskSpec[] {
  const byId = new Map<string, HardTaskSpec>();
  for (const item of cumulativeTasks) {
    byId.set(item.id, item);
  }
  byId.set(task.id, task);
  return [...byId.values()].sort((a, b) => a.step - b.step);
}

export function verifyHardTask(workspaceDir: string, task: HardTaskSpec, cumulativeTasks: readonly HardTaskSpec[]): HardVerificationResult {
  const orderedTasks = deduplicateOrderedTasks(task, cumulativeTasks);
  const allForbidden = orderedTasks.flatMap((t) => [...t.forbiddenPaths]);

  const failedInvariants = [
    ...checkForbiddenPaths(workspaceDir, allForbidden),
    ...checkStaticCodeInvariants(workspaceDir),
    ...checkExtraInvariants(workspaceDir, orderedTasks),
  ];

  const violations = [...failedInvariants];
  let hiddenTestsPassed = 0;
  let hiddenTestsFailed = 0;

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
    }
  } finally {
    rmSync(evalDir, { recursive: true, force: true });
  }

  return {
    passed: violations.length === 0 && hiddenTestsFailed === 0 && hiddenTestsPassed > 0,
    violations,
    failedInvariants,
    hiddenTestsPassed,
    hiddenTestsFailed,
  };
}
