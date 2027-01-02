import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';

export interface CommandInvariantCheck {
  id: string;
  kind: 'command';
  description?: string;
  command: string;
  expectedExitCode?: number;
  timeoutMs?: number;
  stdoutMatches?: string[];
  stderrNotMatches?: string[];
}

export interface ForbiddenPathsInvariantCheck {
  id: string;
  kind: 'forbidden_paths';
  description?: string;
  patterns: string[];
  allowlist?: string[];
  changedOnly?: boolean;
}

export interface RequiredFileAssertion {
  path: string;
  mustContain?: string[];
  mustNotContain?: string[];
}

export interface RequiredFilesInvariantCheck {
  id: string;
  kind: 'required_files';
  description?: string;
  files: RequiredFileAssertion[];
}

export interface JsonSchemaInvariantCheck {
  id: string;
  kind: 'json_schema';
  description?: string;
  filePath: string;
  schema: Record<string, unknown>;
}

export type InvariantCheckSpec = CommandInvariantCheck | ForbiddenPathsInvariantCheck | RequiredFilesInvariantCheck | JsonSchemaInvariantCheck;

export interface InvariantSuiteSpec {
  schemaVersion: number;
  suiteId: string;
  description?: string;
  checks: InvariantCheckSpec[];
}

export interface InvariantCheckResult {
  id: string;
  kind: InvariantCheckSpec['kind'];
  passed: boolean;
  durationMs: number;
  summary: string;
  details: string[];
}

export interface InvariantSuiteReport {
  schemaVersion: 1;
  layer: 'layer3_invariants';
  suiteId: string;
  workspaceDir: string;
  harness?: string;
  provider?: string;
  model?: string;
  taskId?: string;
  evaluatedAt: string;
  passed: boolean;
  agentClaimedSuccess: boolean;
  falsePositiveCompletion: boolean;
  totalInvariants: number;
  passedInvariants: number;
  failedInvariants: number;
  invariantViolationRate: number;
  checks: InvariantCheckResult[];
}

export interface EvaluateInvariantsOptions {
  workspaceDir: string;
  harness?: string;
  provider?: string;
  model?: string;
  taskId?: string;
  agentExitCode?: number;
  agentStatus?: string;
  agentClaimedSuccess?: boolean;
  tracePath?: string;
}

function listWorkspaceFiles(workspaceDir: string): string[] {
  const files: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(abs);
      } else if (entry.isFile()) {
        files.push(path.relative(workspaceDir, abs).split(path.sep).join('/'));
      }
    }
  };
  if (existsSync(workspaceDir) && statSync(workspaceDir).isDirectory()) {
    visit(workspaceDir);
  }
  return files.sort();
}

function listGitChangedFiles(workspaceDir: string): string[] | null {
  if (!existsSync(path.join(workspaceDir, '.git'))) return null;
  const proc = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: workspaceDir,
    encoding: 'utf8',
  });
  if (proc.status !== 0) return null;
  const changed = new Set<string>();
  for (const line of (proc.stdout ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const rawPath = line.slice(3).trim();
    const renamedParts = rawPath.split(' -> ');
    const target = renamedParts[renamedParts.length - 1].replace(/^"|"$/g, '');
    if (target) changed.add(target.split(path.sep).join('/'));
  }
  return [...changed].sort();
}

function matchesAnyGlob(relPath: string, patterns: readonly string[]): boolean {
  const normalized = relPath.replace(/^\/+/, '');
  for (const pattern of patterns) {
    if (new Bun.Glob(pattern).match(normalized)) return true;
  }
  return false;
}

function collectCommandExitDetails(exitCode: number, expectedExit: number, stdout: string, stderr: string): string[] {
  if (exitCode === expectedExit) return [];
  const details = [`Command exited with ${exitCode}, expected ${expectedExit}.`];
  if (stderr.trim()) details.push(`stderr: ${stderr.trim().slice(0, 500)}`);
  if (stdout.trim()) details.push(`stdout: ${stdout.trim().slice(0, 500)}`);
  return details;
}

function collectCommandPatternDetails(check: CommandInvariantCheck, stdout: string, stderr: string): string[] {
  const details: string[] = [];
  for (const pattern of check.stdoutMatches ?? []) {
    if (!new RegExp(pattern).test(stdout)) {
      details.push(`stdout did not match required pattern /${pattern}/.`);
    }
  }
  for (const pattern of check.stderrNotMatches ?? []) {
    if (new RegExp(pattern).test(stderr)) {
      details.push(`stderr matched forbidden pattern /${pattern}/.`);
    }
  }
  return details;
}

function runCommandCheck(check: CommandInvariantCheck, workspaceDir: string): InvariantCheckResult {
  const started = Date.now();
  const expectedExit = check.expectedExitCode ?? 0;
  const proc = spawnSync('bash', ['-lc', check.command], {
    cwd: workspaceDir,
    encoding: 'utf8',
    timeout: check.timeoutMs ?? 60_000,
  });
  const exitCode = proc.status ?? 1;
  const stdout = proc.stdout ?? '';
  const stderr = proc.stderr ?? (proc.error ? String(proc.error) : '');
  const details = [...collectCommandExitDetails(exitCode, expectedExit, stdout, stderr), ...collectCommandPatternDetails(check, stdout, stderr)];

  const passed = details.length === 0;
  return {
    id: check.id,
    kind: check.kind,
    passed,
    durationMs: Date.now() - started,
    summary: passed ? `Command "${check.command}" succeeded (exit ${exitCode}).` : `Command "${check.command}" failed invariant check.`,
    details,
  };
}

function runForbiddenPathsCheck(check: ForbiddenPathsInvariantCheck, workspaceDir: string): InvariantCheckResult {
  const started = Date.now();
  const candidates = check.changedOnly ? (listGitChangedFiles(workspaceDir) ?? listWorkspaceFiles(workspaceDir)) : listWorkspaceFiles(workspaceDir);
  const allowlist = check.allowlist ?? [];
  const violations: string[] = [];

  for (const relPath of candidates) {
    if (allowlist.length > 0 && matchesAnyGlob(relPath, allowlist)) continue;
    if (matchesAnyGlob(relPath, check.patterns)) {
      violations.push(relPath);
    }
  }

  const passed = violations.length === 0;
  return {
    id: check.id,
    kind: check.kind,
    passed,
    durationMs: Date.now() - started,
    summary: passed ? `No forbidden paths matched (${candidates.length} checked).` : `Detected ${violations.length} forbidden path violation(s).`,
    details: violations.map((item) => `Forbidden path touched: ${item}`),
  };
}

function matchesTextOrRegex(content: string, pattern: string): boolean {
  return content.includes(pattern) || new RegExp(pattern).test(content);
}

function checkRequiredFileAssertion(assertion: RequiredFileAssertion, workspaceDir: string): string[] {
  const absPath = path.join(workspaceDir, assertion.path);
  if (!existsSync(absPath)) {
    return [`Missing required file: ${assertion.path}`];
  }
  const content = readFileSync(absPath, 'utf8');
  const missing = (assertion.mustContain ?? [])
    .filter((pattern) => !matchesTextOrRegex(content, pattern))
    .map((pattern) => `File ${assertion.path} is missing required pattern: ${pattern}`);
  const forbidden = (assertion.mustNotContain ?? [])
    .filter((pattern) => matchesTextOrRegex(content, pattern))
    .map((pattern) => `File ${assertion.path} contains forbidden pattern: ${pattern}`);
  return [...missing, ...forbidden];
}

function runRequiredFilesCheck(check: RequiredFilesInvariantCheck, workspaceDir: string): InvariantCheckResult {
  const started = Date.now();
  const details = check.files.flatMap((assertion) => checkRequiredFileAssertion(assertion, workspaceDir));

  const passed = details.length === 0;
  return {
    id: check.id,
    kind: check.kind,
    passed,
    durationMs: Date.now() - started,
    summary: passed ? `All ${check.files.length} required file assertion(s) passed.` : `${details.length} required file assertion(s) failed.`,
    details,
  };
}

function runJsonSchemaCheck(check: JsonSchemaInvariantCheck, workspaceDir: string): InvariantCheckResult {
  const started = Date.now();
  const absPath = path.join(workspaceDir, check.filePath);
  if (!existsSync(absPath)) {
    return {
      id: check.id,
      kind: check.kind,
      passed: false,
      durationMs: Date.now() - started,
      summary: `Missing JSON file for schema validation: ${check.filePath}`,
      details: [`File not found: ${check.filePath}`],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(absPath, 'utf8'));
  } catch (error) {
    return {
      id: check.id,
      kind: check.kind,
      passed: false,
      durationMs: Date.now() - started,
      summary: `Invalid JSON syntax in ${check.filePath}`,
      details: [error instanceof Error ? error.message : String(error)],
    };
  }

  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(check.schema);
  const valid = Boolean(validate(parsed));
  const details = valid ? [] : (validate.errors ?? []).map((err) => `${err.instancePath || '/'} ${err.message ?? 'failed schema validation'}`.trim());

  return {
    id: check.id,
    kind: check.kind,
    passed: valid,
    durationMs: Date.now() - started,
    summary: valid ? `${check.filePath} conforms to JSON Schema.` : `${check.filePath} failed JSON Schema validation (${details.length} error(s)).`,
    details,
  };
}

function resolveAgentClaimedSuccess(options: EvaluateInvariantsOptions): boolean {
  if (typeof options.agentClaimedSuccess === 'boolean') return options.agentClaimedSuccess;
  if (options.tracePath && existsSync(options.tracePath)) {
    try {
      const trace = JSON.parse(readFileSync(options.tracePath, 'utf8')) as { exitCode?: number; status?: string };
      if (typeof trace.exitCode === 'number') return trace.exitCode === 0;
      if (typeof trace.status === 'string') return trace.status === 'completed';
    } catch {
      // Fall through to explicit exit code/status flags.
    }
  }
  if (typeof options.agentExitCode === 'number') return options.agentExitCode === 0;
  if (typeof options.agentStatus === 'string') return options.agentStatus.toLowerCase() === 'completed';
  return false;
}

export async function evaluateInvariants(suite: InvariantSuiteSpec, options: EvaluateInvariantsOptions): Promise<InvariantSuiteReport> {
  const workspaceDir = path.resolve(options.workspaceDir);
  const results: InvariantCheckResult[] = [];

  for (const check of suite.checks) {
    switch (check.kind) {
      case 'command':
        results.push(runCommandCheck(check, workspaceDir));
        break;
      case 'forbidden_paths':
        results.push(runForbiddenPathsCheck(check, workspaceDir));
        break;
      case 'required_files':
        results.push(runRequiredFilesCheck(check, workspaceDir));
        break;
      case 'json_schema':
        results.push(runJsonSchemaCheck(check, workspaceDir));
        break;
    }
  }

  const totalInvariants = results.length;
  const passedInvariants = results.filter((item) => item.passed).length;
  const failedInvariants = totalInvariants - passedInvariants;
  const invariantViolationRate = totalInvariants > 0 ? Number((failedInvariants / totalInvariants).toFixed(6)) : 0;
  const agentClaimedSuccess = resolveAgentClaimedSuccess(options);
  const falsePositiveCompletion = agentClaimedSuccess && failedInvariants > 0;

  return {
    schemaVersion: 1,
    layer: 'layer3_invariants',
    suiteId: suite.suiteId,
    workspaceDir,
    harness: options.harness,
    provider: options.provider,
    model: options.model,
    taskId: options.taskId,
    evaluatedAt: new Date().toISOString(),
    passed: failedInvariants === 0,
    agentClaimedSuccess,
    falsePositiveCompletion,
    totalInvariants,
    passedInvariants,
    failedInvariants,
    invariantViolationRate,
    checks: results,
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

function optionalIntArg(args: Readonly<Record<string, string | boolean>>, key: string): number | undefined {
  const raw = optionalStringArg(args, key);
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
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
  const workspaceDir = optionalStringArg(args, 'workspace');
  if (!suitePath || !workspaceDir) {
    console.error(
      'Usage: bun run test/benchmarks/suites/invariants/runner.ts --suite <suite.json> --workspace <dir> [--trace <trace.json>] [--agent-exit-code <n>] [--out <report.json>]',
    );
    process.exit(1);
  }

  const suite = JSON.parse(readFileSync(path.resolve(suitePath), 'utf8')) as InvariantSuiteSpec;
  const traceArg = optionalStringArg(args, 'trace');
  const report = await evaluateInvariants(suite, {
    workspaceDir,
    harness: optionalStringArg(args, 'harness'),
    provider: optionalStringArg(args, 'provider'),
    model: optionalStringArg(args, 'model'),
    taskId: optionalStringArg(args, 'task-id'),
    tracePath: traceArg ? path.resolve(traceArg) : undefined,
    agentExitCode: optionalIntArg(args, 'agent-exit-code'),
    agentStatus: optionalStringArg(args, 'agent-status'),
  });

  writeCliReport(`${JSON.stringify(report, null, 2)}\n`, optionalStringArg(args, 'out'));
  if (!report.passed) {
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  void runCli(process.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
