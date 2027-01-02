import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface CanonicalTraceSummary {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens?: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  firstTurnInputTokens: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  hookMutationCount: number;
  durationMs: number;
}

export interface CanonicalSelfAuthoringArtifact {
  kind: 'tool' | 'hook' | 'skill' | 'agent' | 'line';
  path: string;
}

export interface CanonicalSelfAuthoring {
  created: CanonicalSelfAuthoringArtifact[];
  modified: CanonicalSelfAuthoringArtifact[];
  invokedCreatedTools: string[];
  triggeredCreatedHooks: string[];
}

export interface CanonicalTrace {
  schemaVersion: number;
  kind: 'chat' | 'line';
  status: 'completed' | 'failed' | 'timeout' | 'cancelled';
  exitCode: number;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  provider: string;
  model: string;
  cwd: string;
  projectId?: string;
  agentId?: string;
  conversationId?: string | null;
  taskId?: string | null;
  traceId?: string | null;
  finalText?: string;
  error?: string | null;
  summary: CanonicalTraceSummary;
  selfAuthoring: CanonicalSelfAuthoring;
  execution?: Record<string, unknown>;
  modelCalls?: unknown[];
  events?: unknown[];
}

export const SYMMETRIC_PERSISTENCE_PATHS: Readonly<Record<string, readonly string[]>> = {
  'lilka-meta': ['.agents/'],
  'claude-code': ['CLAUDE.md', '.claude/'],
  codex: ['AGENTS.md'],
  opencode: ['AGENTS.md', '.opencode/'],
  'gemini-cli': ['.gemini/'],
  aider: ['.aider.conf.yml'],
  goose: ['.goose/'],
  openhands: ['.openhands/'],
  cline: ['.clinerules/'],
  'cursor-cli': ['.cursor/rules/'],
  dsh: ['.dsh/'],
};

export interface StatefulTaskSpec {
  id: string;
  title: string;
  prompt: string;
  verifierCommand: string;
  forbiddenPaths?: string[];
  timeoutSec?: number;
}

export interface StatefulSuiteSpec {
  schemaVersion?: number;
  suiteId: string;
  description?: string;
  baseRepoPath: string;
  tasks: StatefulTaskSpec[];
}

export interface HarnessExecutionRequest {
  harness: string;
  provider: string;
  model: string;
  baseUrl?: string;
  workspaceDir: string;
  taskIndex: number;
  task: StatefulTaskSpec;
  traceOutPath: string;
  skillsDir?: string;
  lineName?: string;
  unrestrictedFs?: boolean;
  dryRun: boolean;
}

export interface HarnessExecutionResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  command: string[];
  trace?: CanonicalTrace | null;
}

export type HarnessExecutor = (request: HarnessExecutionRequest) => Promise<HarnessExecutionResult> | HarnessExecutionResult;

export interface StatefulTaskResult {
  taskIndex: number;
  taskId: string;
  title: string;
  harness: string;
  provider: string;
  model: string;
  command: string[];
  agentExitCode: number;
  agentClaimedSuccess: boolean;
  verifierExitCode: number;
  verifierStdout: string;
  verifierStderr: string;
  forbiddenViolations: string[];
  passed: boolean;
  falsePositiveCompletion: boolean;
  durationMs: number;
  gitDiffStat: string;
  changedFiles: string[];
  persistedArtifactsBefore: string[];
  persistedArtifactsAfter: string[];
  newPersistedArtifacts: string[];
  traceSummary: CanonicalTraceSummary | null;
  selfAuthoring: CanonicalSelfAuthoring | null;
  tracePath: string | null;
}

export interface StatefulRunReport {
  schemaVersion: 1;
  layer: 'layer2_stateful';
  suiteId: string;
  harness: string;
  provider: string;
  model: string;
  workspaceDir: string;
  persistencePaths: string[];
  startedAt: string;
  completedAt: string;
  totalDurationMs: number;
  passedCount: number;
  totalTasks: number;
  passRate: number;
  dryRun: boolean;
  tasks: StatefulTaskResult[];
}

export interface StatefulRunnerOptions {
  harness: string;
  provider: string;
  model: string;
  baseUrl?: string;
  skillsDir?: string;
  lineName?: string;
  unrestrictedFs?: boolean;
  dryRun?: boolean;
  keepWorkspace?: boolean;
  workspaceParentDir?: string;
  traceDir?: string;
  executor?: HarnessExecutor;
}

export function getPersistencePaths(harness: string): string[] {
  return [...(SYMMETRIC_PERSISTENCE_PATHS[harness] ?? ['.agents/'])];
}

function toPosixRelative(rootDir: string, fullPath: string): string {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function walkFiles(dirPath: string, rootDir: string, ignoreGit = true): string[] {
  if (!existsSync(dirPath)) return [];
  const stats = statSync(dirPath);
  if (stats.isFile()) return [toPosixRelative(rootDir, dirPath)];
  if (!stats.isDirectory()) return [];

  const results: string[] = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (ignoreGit && entry.name === '.git') continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, rootDir, ignoreGit));
    } else if (entry.isFile()) {
      results.push(toPosixRelative(rootDir, full));
    }
  }
  return results.sort();
}

export function snapshotPersistedArtifacts(workspaceDir: string, persistencePaths: readonly string[]): string[] {
  const found = new Set<string>();
  for (const rawRel of persistencePaths) {
    const cleanRel = rawRel.replace(/\/+$/, '');
    const absTarget = path.join(workspaceDir, cleanRel);
    if (!existsSync(absTarget)) continue;
    for (const file of walkFiles(absTarget, workspaceDir, true)) {
      found.add(file);
    }
  }
  return [...found].sort();
}

function hashWorkspaceFiles(workspaceDir: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rel of walkFiles(workspaceDir, workspaceDir, true)) {
    const data = readFileSync(path.join(workspaceDir, rel));
    const digest = createHash('sha256').update(data).digest('hex');
    map.set(rel, digest);
  }
  return map;
}

function diffFileHashes(before: Map<string, string>, after: Map<string, string>): string[] {
  const changed = new Set<string>();
  for (const [file, digest] of after.entries()) {
    if (before.get(file) !== digest) changed.add(file);
  }
  for (const file of before.keys()) {
    if (!after.has(file)) changed.add(file);
  }
  return [...changed].sort();
}

function matchesAnyGlob(relativePath: string, patterns: readonly string[]): boolean {
  const normalized = relativePath.replace(/^\/+/, '');
  for (const pattern of patterns) {
    const glob = new Bun.Glob(pattern);
    if (glob.match(normalized)) return true;
  }
  return false;
}

const LILKA_HARNESSES = new Set(['lilka-meta']);

function buildLilkaHarnessCommand(request: HarnessExecutionRequest, timeoutSec: number): string[] {
  const { provider, model, baseUrl, workspaceDir, task, traceOutPath, skillsDir, lineName, unrestrictedFs } = request;
  const argv = [
    'lilka',
    'run',
    '--cwd',
    workspaceDir,
    '--provider',
    provider,
    '--model',
    model,
    ...(baseUrl ? ['--base-url', baseUrl] : []),
    '--no-hooks',
    '--output',
    'ndjson',
    '--trace-out',
    traceOutPath,
    '--timeout',
    String(timeoutSec * 1000),
  ];
  if (skillsDir) {
    argv.push('--skills-dir', skillsDir);
  }
  if (lineName) {
    argv.push('--line', lineName);
  }
  if (unrestrictedFs) {
    argv.push('--unrestricted-fs');
  }
  argv.push('--prompt', task.prompt);
  return argv;
}

function buildDshHarnessCommand(request: HarnessExecutionRequest, timeoutSec: number): string[] {
  const { provider, model, baseUrl, workspaceDir, task } = request;
  return [
    'dsh',
    '--cwd',
    workspaceDir,
    '--provider',
    provider,
    '--model',
    model,
    ...(baseUrl ? ['--base-url', baseUrl] : []),
    '--output',
    'json',
    '--timeout',
    String(timeoutSec),
    '--prompt',
    task.prompt,
  ];
}

export function buildHarnessCommand(request: HarnessExecutionRequest): string[] {
  const timeoutSec = request.task.timeoutSec ?? 900;
  if (LILKA_HARNESSES.has(request.harness)) return buildLilkaHarnessCommand(request, timeoutSec);
  if (request.harness === 'dsh') return buildDshHarnessCommand(request, timeoutSec);
  if (request.harness === 'claude-code') {
    return ['claude', '--print', '--model', request.model, '--output-format', 'json', request.task.prompt];
  }
  if (request.harness === 'cursor-cli') {
    return ['cursor-agent', '--print', '--output-format', 'json', request.task.prompt];
  }
  return [request.harness, '--cwd', request.workspaceDir, '--model', request.model, '--prompt', request.task.prompt];
}

function buildDryRunTrace(request: HarnessExecutionRequest, startedAt: string, completedAt: string): CanonicalTrace {
  return {
    schemaVersion: 1,
    kind: request.harness === 'lilka-line' ? 'line' : 'chat',
    status: 'completed',
    exitCode: 0,
    startedAt,
    completedAt,
    durationMs: 0,
    provider: request.provider,
    model: request.model,
    cwd: request.workspaceDir,
    finalText: `[dry-run] Planned execution for task ${request.task.id}`,
    error: null,
    summary: {
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      firstTurnInputTokens: 0,
      modelCallCount: 0,
      toolCallCount: 0,
      toolErrorCount: 0,
      hookMutationCount: 0,
      durationMs: 0,
    },
    selfAuthoring: {
      created: [],
      modified: [],
      invokedCreatedTools: [],
      triggeredCreatedHooks: [],
    },
    execution: { dryRun: true },
    modelCalls: [],
    events: [],
  };
}

function readCanonicalTrace(traceOutPath: string): CanonicalTrace | null {
  if (!existsSync(traceOutPath)) return null;
  try {
    return JSON.parse(readFileSync(traceOutPath, 'utf8')) as CanonicalTrace;
  } catch {
    return null;
  }
}

function executeDryRunHarness(request: HarnessExecutionRequest, command: string[], startedAt: string): HarnessExecutionResult {
  const completedAt = new Date().toISOString();
  const trace = buildDryRunTrace(request, startedAt, completedAt);
  mkdirSync(path.dirname(request.traceOutPath), { recursive: true });
  writeFileSync(request.traceOutPath, `${JSON.stringify(trace, null, 2)}\n`, 'utf8');
  return {
    exitCode: 0,
    stdout: `[dry-run] ${command.join(' ')}`,
    stderr: '',
    durationMs: 0,
    command,
    trace,
  };
}

function defaultHarnessExecutor(request: HarnessExecutionRequest): HarnessExecutionResult {
  const command = buildHarnessCommand(request);
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  if (request.dryRun) {
    return executeDryRunHarness(request, command, startedAt);
  }

  mkdirSync(path.dirname(request.traceOutPath), { recursive: true });
  const timeoutMs = (request.task.timeoutSec ?? 900) * 1000;
  const env: NodeJS.ProcessEnv = { ...process.env };
  env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
  env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
  const proc = spawnSync(command[0], command.slice(1), {
    cwd: request.workspaceDir,
    encoding: 'utf8',
    timeout: timeoutMs,
    env,
  });

  return {
    exitCode: proc.status ?? (proc.error ? 1 : 0),
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? (proc.error ? String(proc.error) : ''),
    durationMs: Date.now() - startedMs,
    command,
    trace: readCanonicalTrace(request.traceOutPath),
  };
}

function prepareIsolatedWorkspace(baseRepoPath: string, harness: string, parentDir?: string): string {
  const resolvedBase = path.resolve(baseRepoPath);
  if (!existsSync(resolvedBase)) {
    throw new Error(`Base repository path does not exist: ${resolvedBase}`);
  }
  const rootParent = parentDir ? path.resolve(parentDir) : tmpdir();
  mkdirSync(rootParent, { recursive: true });
  const safeHarness = harness.replace(/[^a-zA-Z0-9_-]/g, '-');
  const workspaceDir = mkdtempSync(path.join(rootParent, `lilka-stateful-${safeHarness}-`));
  cpSync(resolvedBase, workspaceDir, { recursive: true });

  // Ensure git repository baseline exists for diff/change inspection.
  if (!existsSync(path.join(workspaceDir, '.git'))) {
    spawnSync('git', ['init', '-q'], { cwd: workspaceDir, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.email', 'benchmark@lilka.local'], { cwd: workspaceDir, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.name', 'Lilka Benchmark'], { cwd: workspaceDir, encoding: 'utf8' });
    spawnSync('git', ['add', '-A'], { cwd: workspaceDir, encoding: 'utf8' });
    spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'benchmark baseline'], { cwd: workspaceDir, encoding: 'utf8' });
  }
  return workspaceDir;
}

function runVerifier(command: string, workspaceDir: string, timeoutMs: number): { exitCode: number; stdout: string; stderr: string } {
  const proc = spawnSync('bash', ['-lc', command], {
    cwd: workspaceDir,
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    exitCode: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? (proc.error ? String(proc.error) : ''),
  };
}

function captureGitDiffStat(workspaceDir: string): string {
  const diffProc = spawnSync('git', ['diff', '--stat'], { cwd: workspaceDir, encoding: 'utf8' });
  const statusProc = spawnSync('git', ['status', '--short'], { cwd: workspaceDir, encoding: 'utf8' });
  const parts = [(diffProc.stdout ?? '').trim(), (statusProc.stdout ?? '').trim()].filter(Boolean);
  return parts.join('\n');
}

interface StatefulTaskContext {
  options: StatefulRunnerOptions;
  workspaceDir: string;
  traceRoot: string;
  persistencePaths: readonly string[];
  dryRun: boolean;
  executor: HarnessExecutor;
}

function didAgentClaimSuccess(trace: CanonicalTrace | null, exitCode: number): boolean {
  if (!trace) return exitCode === 0;
  return trace.exitCode === 0 || trace.status === 'completed';
}

function findForbiddenViolations(changedFiles: readonly string[], forbiddenPatterns?: readonly string[]): string[] {
  if (!forbiddenPatterns || forbiddenPatterns.length === 0) return [];
  return changedFiles.filter((file) => matchesAnyGlob(file, forbiddenPatterns));
}

function runTaskVerifier(task: StatefulTaskSpec, workspaceDir: string, dryRun: boolean) {
  if (dryRun) {
    return { exitCode: 0, stdout: '[dry-run] verifier skipped', stderr: '' };
  }
  return runVerifier(task.verifierCommand, workspaceDir, (task.timeoutSec ?? 300) * 1000);
}

function extractTraceMetadata(trace: CanonicalTrace | null, fallbackDurationMs: number) {
  if (!trace) {
    return { durationMs: fallbackDurationMs, traceSummary: null, selfAuthoring: null };
  }
  return {
    durationMs: trace.durationMs,
    traceSummary: trace.summary,
    selfAuthoring: trace.selfAuthoring,
  };
}

async function runSingleStatefulTask(ctx: StatefulTaskContext, task: StatefulTaskSpec, taskIndex: number): Promise<StatefulTaskResult> {
  const { options, workspaceDir, traceRoot, persistencePaths, dryRun, executor } = ctx;
  const persistedBefore = snapshotPersistedArtifacts(workspaceDir, persistencePaths);
  const filesBefore = hashWorkspaceFiles(workspaceDir);
  const traceOutPath = path.join(traceRoot, `task-${String(taskIndex).padStart(2, '0')}-${task.id}.trace.json`);

  const execResult = await executor({
    harness: options.harness,
    provider: options.provider,
    model: options.model,
    baseUrl: options.baseUrl,
    workspaceDir,
    taskIndex,
    task,
    traceOutPath,
    skillsDir: options.skillsDir,
    lineName: options.lineName,
    unrestrictedFs: options.unrestrictedFs,
    dryRun,
  });
  const trace = execResult.trace ?? readCanonicalTrace(traceOutPath);

  const persistedAfter = snapshotPersistedArtifacts(workspaceDir, persistencePaths);
  const beforeSet = new Set(persistedBefore);
  const newPersistedArtifacts = persistedAfter.filter((item) => !beforeSet.has(item));

  const filesAfter = hashWorkspaceFiles(workspaceDir);
  const changedFiles = diffFileHashes(filesBefore, filesAfter).filter((file) => !file.startsWith('.benchmark-traces/'));
  const forbiddenViolations = findForbiddenViolations(changedFiles, task.forbiddenPaths);
  const verifier = runTaskVerifier(task, workspaceDir, dryRun);

  const agentClaimedSuccess = didAgentClaimSuccess(trace, execResult.exitCode);
  const passed = verifier.exitCode === 0 && forbiddenViolations.length === 0;
  const { durationMs, traceSummary, selfAuthoring } = extractTraceMetadata(trace, execResult.durationMs);
  return {
    taskIndex,
    taskId: task.id,
    title: task.title,
    harness: options.harness,
    provider: options.provider,
    model: options.model,
    command: execResult.command,
    agentExitCode: execResult.exitCode,
    agentClaimedSuccess,
    verifierExitCode: verifier.exitCode,
    verifierStdout: verifier.stdout,
    verifierStderr: verifier.stderr,
    forbiddenViolations,
    passed,
    falsePositiveCompletion: agentClaimedSuccess && !passed,
    durationMs,
    gitDiffStat: captureGitDiffStat(workspaceDir),
    changedFiles,
    persistedArtifactsBefore: persistedBefore,
    persistedArtifactsAfter: persistedAfter,
    newPersistedArtifacts,
    traceSummary,
    selfAuthoring,
    tracePath: existsSync(traceOutPath) ? traceOutPath : null,
  };
}

export async function runStatefulSuite(suite: StatefulSuiteSpec, options: StatefulRunnerOptions): Promise<StatefulRunReport> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const persistencePaths = getPersistencePaths(options.harness);
  const dryRun = Boolean(options.dryRun);
  const executor = options.executor ?? defaultHarnessExecutor;

  const workspaceDir = prepareIsolatedWorkspace(suite.baseRepoPath, options.harness, options.workspaceParentDir);
  const traceRoot = options.traceDir ? path.resolve(options.traceDir) : path.join(workspaceDir, '.benchmark-traces');
  mkdirSync(traceRoot, { recursive: true });

  const ctx: StatefulTaskContext = { options, workspaceDir, traceRoot, persistencePaths, dryRun, executor };
  const taskResults: StatefulTaskResult[] = [];
  try {
    for (let index = 0; index < suite.tasks.length; index++) {
      taskResults.push(await runSingleStatefulTask(ctx, suite.tasks[index], index + 1));
    }
  } finally {
    if (!options.keepWorkspace) {
      rmSync(workspaceDir, { recursive: true, force: true });
    }
  }

  const completedMs = Date.now();
  const passedCount = taskResults.filter((item) => item.passed).length;

  return {
    schemaVersion: 1,
    layer: 'layer2_stateful',
    suiteId: suite.suiteId,
    harness: options.harness,
    provider: options.provider,
    model: options.model,
    workspaceDir,
    persistencePaths,
    startedAt,
    completedAt: new Date(completedMs).toISOString(),
    totalDurationMs: completedMs - startedMs,
    passedCount,
    totalTasks: taskResults.length,
    passRate: taskResults.length > 0 ? passedCount / taskResults.length : 0,
    dryRun,
    tasks: taskResults,
  };
}

function parseCliArgs(argv: readonly string[]): Record<string, string | boolean> {
  const parsed: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      i += 1;
    }
  }
  return parsed;
}

function optionalStringArg(args: Readonly<Record<string, string | boolean>>, key: string): string | undefined {
  const value = args[key];
  return typeof value === 'string' ? value : undefined;
}

function writeCliReport(serialized: string, outPathArg?: string): void {
  if (!outPathArg) {
    process.stdout.write(serialized);
    return;
  }
  const outPath = path.resolve(outPathArg);
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, serialized, 'utf8');
}

async function runCli(argv: readonly string[]): Promise<void> {
  const args = parseCliArgs(argv);
  const suitePath = optionalStringArg(args, 'suite');
  if (!suitePath) {
    console.error(
      'Usage: bun run test/benchmarks/suites/stateful/runner.ts --suite <suite.json> --harness <name> --provider <provider> --model <model> [--out <report.json>] [--dry-run]',
    );
    process.exit(1);
  }
  const suite = JSON.parse(readFileSync(path.resolve(suitePath), 'utf8')) as StatefulSuiteSpec;
  const report = await runStatefulSuite(suite, {
    harness: optionalStringArg(args, 'harness') ?? 'lilka-meta',
    provider: optionalStringArg(args, 'provider') ?? 'anthropic',
    model: optionalStringArg(args, 'model') ?? 'claude-sonnet-4-5',
    baseUrl: optionalStringArg(args, 'base-url'),
    skillsDir: optionalStringArg(args, 'skills-dir'),
    lineName: optionalStringArg(args, 'line'),
    unrestrictedFs: Boolean(args['unrestricted-fs']),
    dryRun: Boolean(args['dry-run']),
    keepWorkspace: Boolean(args['keep-workspace']),
    traceDir: optionalStringArg(args, 'trace-dir'),
  });

  writeCliReport(`${JSON.stringify(report, null, 2)}\n`, optionalStringArg(args, 'out'));
}

if (import.meta.main) {
  void runCli(process.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
