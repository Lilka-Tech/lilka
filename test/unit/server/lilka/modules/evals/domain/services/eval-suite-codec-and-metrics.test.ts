import { describe, expect, it } from 'bun:test';
import { computePassAtK, computePassPowK, summarizeEvalRun } from '@/server/lilka/evals/domain/services/eval-metrics.helper';
import { PortableEvalSuiteCodec } from '@/server/lilka/evals/domain/services/portable-eval-suite.codec';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

describe('PortableEvalSuiteCodec', () => {
  it('round-trips suite.yaml and cases/*.md with thresholds, sandbox, trigger_tests and all grader layers', () => {
    const suite = {
      id: 'backend-guardrails',
      name: 'Backend Guardrails Suite',
      description: 'Validates DI value imports and concise responses',
      targetType: EvalTargetType.SKILL,
      targetRef: 'skill:backend-engineer',
      mode: EvalRunMode.SANDBOX,
      kind: 'regression' as const,
      trials: 3,
      thresholds: { minPassRate: 0.9, minPassPowK: 0.7, maxCostUsd: 0.5, timeoutMs: 30_000 },
      sandbox: { allowShell: true, allowedTools: ['read_file', 'run_command'], allowNetwork: false, copyFixtures: true },
      judgeModel: 'gemini-2.5-flash',
      tags: ['backend', 'ci'],
    };

    const suiteYaml = PortableEvalSuiteCodec.serializeSuite(suite);
    expect(suiteYaml).toContain('target_type: skill');
    expect(suiteYaml).toContain('allow_shell: true');
    const parsedSuite = PortableEvalSuiteCodec.parseSuite(suiteYaml, 'fallback');
    expect(parsedSuite).toEqual(suite);

    const evalCase = {
      id: 'preserve-di-imports',
      title: 'Keep NestJS DI imports as values',
      prompt: 'Edit UserService and confirm runtime DI imports are preserved.',
      tags: ['di', 'nestjs'],
      compareSkillLift: true,
      triggerTests: {
        shouldTrigger: ['Refactor UserService constructor injection'],
        shouldNotTrigger: ['Translate marketing copy to Spanish'],
      },
      graders: [
        { type: 'contains' as const, value: 'UserService', caseSensitive: true },
        { type: 'json_schema' as const, schema: { type: 'object', required: ['ok'] } },
        { type: 'tool_called' as const, toolName: 'read_file', minCount: 1 },
        { type: 'tool_not_called' as const, toolName: 'git_push' },
        { type: 'skill_triggered' as const, skillSlug: 'backend-engineer', expected: true },
        { type: 'command' as const, command: 'bun test', expectedExitCode: 0 },
        { type: 'file_exists' as const, path: 'src/user.service.ts' },
        { type: 'file_contains' as const, path: 'src/user.service.ts', value: 'export class' },
        { type: 'git_diff_matches' as const, pattern: '\\+export class' },
        { type: 'llm_judge' as const, rubric: 'Must cite evidence' },
        { type: 'human' as const, instructions: 'Confirm tone' },
      ],
    };

    const caseMd = PortableEvalSuiteCodec.serializeCase(evalCase);
    const parsedCase = PortableEvalSuiteCodec.parseCase(caseMd, 'fallback-case');
    expect(parsedCase.id).toBe(evalCase.id);
    expect(parsedCase.compareSkillLift).toBe(true);
    expect(parsedCase.triggerTests).toEqual(evalCase.triggerTests);
    expect(parsedCase.graders.length).toBe(11);
    expect(parsedCase.prompt).toBe(evalCase.prompt);
  });
});

describe('eval-metrics.helper', () => {
  it('computes pass@k and pass^k accurately without factorial overflow', () => {
    expect(computePassAtK(4, 2, 1)).toBeCloseTo(0.5, 5);
    expect(computePassAtK(4, 2, 2)).toBeCloseTo(1 - (2 * 1) / (4 * 3), 5);
    expect(computePassAtK(3, 3, 3)).toBe(1);
    expect(computePassAtK(3, 0, 2)).toBe(0);
    expect(computePassPowK(0.8, 3)).toBeCloseTo(0.512, 5);
  });

  it('computes A/B delta and skillLift and honors threshold gating', () => {
    const abSummary = summarizeEvalRun(
      [
        { caseId: 'c1', variant: 'baseline', passed: false, tokensIn: 100, tokensOut: 50, costUsd: 0.01, durationMs: 100 },
        { caseId: 'c1', variant: 'candidate', passed: true, tokensIn: 110, tokensOut: 60, costUsd: 0.02, durationMs: 120 },
      ],
      { trialsPerCase: 1, isComparison: true },
    );
    expect(abSummary.baselinePassRate).toBe(0);
    expect(abSummary.candidatePassRate).toBe(1);
    expect(abSummary.delta).toBe(1);
    expect(abSummary.thresholdPassed).toBe(true);
    expect(abSummary.costUsd).toBe(0.03);

    const skillSummary = summarizeEvalRun(
      [
        { caseId: 's1', variant: 'without_skill', passed: false, tokensIn: 50, tokensOut: 20, costUsd: 0.01, durationMs: 80 },
        { caseId: 's1', variant: 'with_skill', passed: true, tokensIn: 80, tokensOut: 30, costUsd: 0.01, durationMs: 90 },
      ],
      { trialsPerCase: 1, thresholds: { minPassRate: 1 } },
    );
    expect(skillSummary.withoutSkillPassRate).toBe(0);
    expect(skillSummary.withSkillPassRate).toBe(1);
    expect(skillSummary.skillLift).toBe(1);
  });
});
