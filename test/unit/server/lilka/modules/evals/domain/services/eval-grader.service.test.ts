import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EvalGraderService } from '@/server/lilka/evals/domain/services/eval-grader.service';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('EvalGraderService', () => {
  const grader = new EvalGraderService();

  it('evaluates deterministic code graders, json_schema via ajv, tool/skill assertions and llm_judge', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-eval-grader-'));
    tempDirs.push(dir);
    await writeFile(join(dir, 'output.txt'), 'hello verified world', 'utf8');

    const results = await grader.gradeAll(
      [
        { type: 'regex', pattern: '^\\{"status":"ok"\\}$' },
        { type: 'contains', value: 'verified' },
        { type: 'exact_match', expected: '{"status":"ok","note":"verified"}' },
        { type: 'json_schema', schema: { type: 'object', properties: { status: { const: 'ok' } }, required: ['status'] } },
        { type: 'tool_called', toolName: 'read_file', minCount: 1 },
        { type: 'tool_not_called', toolName: 'git_push' },
        { type: 'skill_triggered', skillSlug: 'deploy-check', expected: true },
        { type: 'file_exists', path: 'output.txt' },
        { type: 'file_contains', path: 'output.txt', value: 'verified world' },
        { type: 'git_diff_matches', pattern: '\\+verified' },
        { type: 'command', command: 'echo ok-cmd', expectedExitCode: 0, stdoutContains: 'ok-cmd' },
        { type: 'llm_judge', rubric: 'Must confirm ok status' },
        { type: 'human', instructions: 'Spot-check quality' },
      ],
      {
        prompt: 'Check output',
        outputText: '{"status":"ok","note":"verified"}',
        toolCalls: ['read_file'],
        triggeredSkills: ['deploy-check'],
        sandboxCwd: dir,
        sandboxDiff: '+verified',
        judgeRunner: {
          judgeBinary: async () => ({ passed: true, reason: 'Matches rubric' }),
        },
      },
    );

    expect(results.find((r) => r.type === 'regex')?.passed).toBe(false);
    expect(results.find((r) => r.type === 'contains')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'exact_match')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'json_schema')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'tool_called')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'tool_not_called')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'skill_triggered')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'file_exists')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'file_contains')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'git_diff_matches')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'command')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'llm_judge')?.passed).toBe(true);
    expect(results.find((r) => r.type === 'human')?.layer).toBe('human');

    const autoScore = grader.applyHumanOverride(results, null);
    expect(autoScore.passed).toBe(false);

    const overridden = grader.applyHumanOverride(results, {
      passed: true,
      note: 'Reviewed acceptable',
      reviewerPrincipalId: 'user-1',
      updatedAt: new Date().toISOString(),
    });
    expect(overridden).toEqual({ passed: true, score: 1 });
  });

  it('blocks file_exists and file_contains path escape outside sandbox root', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-eval-escape-'));
    tempDirs.push(dir);
    const results = await grader.gradeAll(
      [
        { type: 'file_exists', path: '../secret.txt' },
        { type: 'file_contains', path: '../../etc/passwd', value: 'root' },
      ],
      { prompt: 'Escape', outputText: '', sandboxCwd: dir },
    );
    expect(results.every((r) => !r.passed && r.reason.includes('escapes sandbox'))).toBe(true);
  });
});
