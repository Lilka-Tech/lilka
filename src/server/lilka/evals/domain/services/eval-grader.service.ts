import { exec as execCallback } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import type { EvalGraderResult, EvalGraderSpec, EvalHumanOverride } from '../eval-suite.types';

const execAsync = promisify(execCallback);

type DeterministicGrader = Exclude<EvalGraderSpec, { type: 'llm_judge' } | { type: 'human' }>;
type CheckOutcome = { passed: boolean; reason: string };

export interface EvalJudgeRunner {
  judgeBinary(input: {
    rubric: string;
    prompt: string;
    outputText: string;
    sandboxDiff?: string | null;
    judgeModel?: string;
    signal?: AbortSignal;
  }): Promise<{ passed: boolean; reason: string }>;
}

export interface EvalGraderContext {
  readonly prompt: string;
  readonly outputText: string;
  readonly toolCalls?: readonly string[];
  readonly triggeredSkills?: readonly string[];
  readonly sandboxCwd?: string | null;
  readonly sandboxDiff?: string | null;
  readonly judgeModel?: string;
  readonly signal?: AbortSignal;
  readonly judgeRunner?: EvalJudgeRunner;
}

function isPathInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function tryParseJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*\r?\n([\s\S]*?)```/i.exec(trimmed);
  return JSON.parse(fenced?.[1]?.trim() || trimmed);
}

function gradeRegex(output: string, pattern: string, flags?: string, negate?: boolean, label = 'Output'): CheckOutcome {
  const matched = new RegExp(pattern, flags ?? '').test(output);
  const passed = negate ? !matched : matched;
  return { passed, reason: passed ? `${label} matched pattern` : `${label} did not satisfy /${pattern}/${flags ?? ''}` };
}

function gradeContains(grader: Extract<DeterministicGrader, { type: 'contains' }>, outputText: string): CheckOutcome {
  const haystack = grader.caseSensitive ? outputText : outputText.toLowerCase();
  const needle = grader.caseSensitive ? grader.value : grader.value.toLowerCase();
  const passed = grader.negate ? !haystack.includes(needle) : haystack.includes(needle);
  return { passed, reason: passed ? 'Substring assertion passed' : `Substring "${grader.value}" expectation failed` };
}

function gradeExactMatch(grader: Extract<DeterministicGrader, { type: 'exact_match' }>, outputText: string): CheckOutcome {
  const actual = grader.trim === false ? outputText : outputText.trim();
  const expected = grader.trim === false ? grader.expected : grader.expected.trim();
  const passed = actual === expected;
  return { passed, reason: passed ? 'Exact match passed' : 'Output did not exactly match expected value' };
}

function gradeJsonSchema(ajv: Ajv, schema: Record<string, unknown>, outputText: string): CheckOutcome {
  try {
    const validate = ajv.compile(schema);
    const valid = Boolean(validate(tryParseJson(outputText)));
    return { passed: valid, reason: valid ? 'Output matches JSON schema' : ajv.errorsText(validate.errors) };
  } catch (error) {
    return { passed: false, reason: `Invalid JSON output: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function gradeToolOrSkill(
  grader: Extract<DeterministicGrader, { type: 'tool_called' | 'tool_not_called' | 'skill_triggered' }>,
  ctx: EvalGraderContext,
): CheckOutcome {
  if (grader.type === 'skill_triggered') {
    const triggered = (ctx.triggeredSkills ?? []).includes(grader.skillSlug);
    const passed = triggered === grader.expected;
    return {
      passed,
      reason: passed
        ? `Skill "${grader.skillSlug}" trigger matched expected=${grader.expected}`
        : `Expected skill "${grader.skillSlug}" triggered=${grader.expected}, got ${triggered}`,
    };
  }
  const count = (ctx.toolCalls ?? []).filter((name) => name === grader.toolName).length;
  if (grader.type === 'tool_not_called') {
    return {
      passed: count === 0,
      reason: count === 0 ? `Tool ${grader.toolName} was not called` : `Tool ${grader.toolName} was unexpectedly called ${count}x`,
    };
  }
  const minCount = grader.minCount ?? 1;
  const passed = count >= minCount;
  return { passed, reason: passed ? `Tool ${grader.toolName} called ${count}x` : `Expected ${grader.toolName} >= ${minCount}x, got ${count}x` };
}

async function gradeSandboxFile(
  grader: Extract<DeterministicGrader, { type: 'file_exists' | 'file_contains' }>,
  sandboxCwd: string | null | undefined,
): Promise<CheckOutcome> {
  if (!sandboxCwd) return { passed: false, reason: `${grader.type} requires sandbox execution` };
  const target = resolve(sandboxCwd, grader.path);
  if (!isPathInside(resolve(sandboxCwd), target)) return { passed: false, reason: 'Path escapes sandbox root' };
  if (grader.type === 'file_exists') {
    const exists = await access(target)
      .then(() => true)
      .catch(() => false);
    const passed = grader.negate ? !exists : exists;
    return { passed, reason: passed ? `File check passed: ${grader.path}` : `File check failed: ${grader.path} (exists=${exists})` };
  }
  const content = await readFile(target, 'utf8').catch(() => null);
  if (content === null) return { passed: false, reason: `File not found in sandbox: ${grader.path}` };
  const passed = grader.negate ? !content.includes(grader.value) : content.includes(grader.value);
  return { passed, reason: passed ? `File content assertion passed: ${grader.path}` : `File "${grader.path}" failed contains "${grader.value}"` };
}

async function gradeCommand(grader: Extract<DeterministicGrader, { type: 'command' }>, sandboxCwd: string | null | undefined): Promise<CheckOutcome> {
  if (!sandboxCwd) return { passed: false, reason: 'command grader requires sandbox execution' };
  let code = 0;
  let combined = '';
  let stderrText = '';
  try {
    const { stdout, stderr } = await execAsync(grader.command, {
      cwd: sandboxCwd,
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, LILKA_INTERNAL: '1', DOTAGENTS_EVAL_SANDBOX: '1' },
    });
    combined = `${stdout}\n${stderr}`;
    stderrText = stderr;
  } catch (error) {
    code = typeof (error as { code?: unknown })?.code === 'number' ? (error as { code: number }).code : 1;
    stderrText = String((error as { stderr?: unknown })?.stderr ?? '');
    combined = `${String((error as { stdout?: unknown })?.stdout ?? '')}\n${stderrText}`;
  }
  const stdoutOk = grader.stdoutContains ? combined.includes(grader.stdoutContains) : true;
  const passed = code === grader.expectedExitCode && stdoutOk;
  return {
    passed,
    reason: passed ? `Command exited ${code} as expected` : `Command exited ${code} (expected ${grader.expectedExitCode}): ${stderrText.slice(0, 180)}`,
  };
}

@Injectable()
export class EvalGraderService {
  private readonly ajv = new Ajv({ allErrors: true, strict: false });

  async gradeAll(graders: readonly EvalGraderSpec[], ctx: EvalGraderContext): Promise<EvalGraderResult[]> {
    const results: EvalGraderResult[] = [];
    for (let index = 0; index < graders.length; index += 1) {
      const grader = graders[index];
      const graderId = grader.id ?? `${grader.type}-${index + 1}`;
      results.push(await this.gradeOne(graderId, grader, ctx));
    }
    return results;
  }

  applyHumanOverride(autoResults: readonly EvalGraderResult[], override: EvalHumanOverride | null): { passed: boolean; score: number } {
    if (override) return { passed: override.passed, score: override.passed ? 1 : 0 };
    const automated = autoResults.filter((result) => result.layer !== 'human');
    if (automated.length === 0) return { passed: true, score: 1 };
    const passedCount = automated.filter((result) => result.passed).length;
    return { passed: passedCount === automated.length, score: Math.round((passedCount / automated.length) * 10_000) / 10_000 };
  }

  private async gradeOne(graderId: string, grader: EvalGraderSpec, ctx: EvalGraderContext): Promise<EvalGraderResult> {
    if (grader.type === 'human') {
      return { graderId, layer: 'human', type: 'human', passed: true, score: 1, reason: `Awaiting optional human calibration: ${grader.instructions}` };
    }
    if (grader.type === 'llm_judge') {
      if (!ctx.judgeRunner) {
        return { graderId, layer: 'llm_judge', type: 'llm_judge', passed: false, score: 0, reason: 'No LLM judge runner configured for this evaluation' };
      }
      const verdict = await ctx.judgeRunner.judgeBinary({
        rubric: grader.rubric,
        prompt: ctx.prompt,
        outputText: ctx.outputText,
        sandboxDiff: ctx.sandboxDiff,
        judgeModel: grader.judgeModel ?? ctx.judgeModel,
        signal: ctx.signal,
      });
      return { graderId, layer: 'llm_judge', type: 'llm_judge', passed: verdict.passed, score: verdict.passed ? 1 : 0, reason: verdict.reason };
    }
    const result = await this.runDeterministic(grader, ctx);
    return { graderId, layer: 'code', type: grader.type, passed: result.passed, score: result.passed ? 1 : 0, reason: result.reason };
  }

  private runDeterministic(grader: DeterministicGrader, ctx: EvalGraderContext): CheckOutcome | Promise<CheckOutcome> {
    if (grader.type === 'regex') return gradeRegex(ctx.outputText, grader.pattern, grader.flags, grader.negate);
    if (grader.type === 'contains') return gradeContains(grader, ctx.outputText);
    if (grader.type === 'exact_match') return gradeExactMatch(grader, ctx.outputText);
    if (grader.type === 'json_schema') return gradeJsonSchema(this.ajv, grader.schema, ctx.outputText);
    if (grader.type === 'git_diff_matches') return gradeRegex(ctx.sandboxDiff ?? '', grader.pattern, grader.flags, grader.negate, 'Sandbox git diff');
    if (grader.type === 'tool_called' || grader.type === 'tool_not_called' || grader.type === 'skill_triggered') return gradeToolOrSkill(grader, ctx);
    if (grader.type === 'file_exists' || grader.type === 'file_contains') return gradeSandboxFile(grader, ctx.sandboxCwd);
    return gradeCommand(grader, ctx.sandboxCwd);
  }
}
