import { parseFrontmatterMarkdown, parseYamlObject, serializeFrontmatterMarkdown, serializeYamlObject, toDotAgentsSlug } from '@/server/shared/dotagents';
import { type EvalCaseDefinition, EvalCaseSchema, type EvalGraderSpec, type EvalSuiteDefinition, EvalSuiteSchema } from '../eval-suite.types';

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? Number(value) : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function parseSuiteThresholds(raw: Record<string, unknown>): Record<string, unknown> {
  const minPassRate = optionalNumber(raw.min_pass_rate ?? raw.minPassRate);
  const minPassPowK = optionalNumber(raw.min_pass_pow_k ?? raw.minPassPowK);
  const maxCostUsd = optionalNumber(raw.max_cost_usd ?? raw.maxCostUsd);
  const timeoutMs = optionalNumber(raw.timeout_ms ?? raw.timeoutMs);
  return {
    ...(minPassRate !== undefined ? { minPassRate } : {}),
    ...(minPassPowK !== undefined ? { minPassPowK } : {}),
    ...(maxCostUsd !== undefined ? { maxCostUsd } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  };
}

function parseSuiteSandbox(raw: Record<string, unknown>): Record<string, unknown> {
  const allowedTools = raw.allowed_tools ?? raw.allowedTools;
  const copyFixtures = raw.copy_fixtures ?? raw.copyFixtures;
  return {
    allowShell: Boolean(raw.allow_shell ?? raw.allowShell ?? false),
    ...(Array.isArray(allowedTools) ? { allowedTools: allowedTools as string[] } : {}),
    allowNetwork: Boolean(raw.allow_network ?? raw.allowNetwork ?? false),
    copyFixtures: copyFixtures !== undefined ? Boolean(copyFixtures) : true,
  };
}

function snakeToCamelSuite(raw: Record<string, unknown>, fallbackSlug: string): Record<string, unknown> {
  const normalizedSlug = toDotAgentsSlug(String(raw.id ?? fallbackSlug), 80, fallbackSlug);
  const description = optionalString(raw.description)?.trim();
  const judgeModel = optionalString(raw.judge_model ?? raw.judgeModel);
  const targetRef = optionalString(raw.target_ref ?? raw.targetRef) ?? 'agent:default';
  return {
    id: normalizedSlug,
    name: optionalString(raw.name)?.trim() || normalizedSlug,
    ...(description ? { description } : {}),
    targetType: raw.target_type ?? raw.targetType ?? 'agent_prompt',
    targetRef,
    mode: raw.mode ?? 'lightweight',
    kind: raw.kind ?? 'regression',
    trials: optionalNumber(raw.trials) ?? 1,
    thresholds: parseSuiteThresholds((raw.thresholds ?? {}) as Record<string, unknown>),
    sandbox: parseSuiteSandbox((raw.sandbox ?? {}) as Record<string, unknown>),
    ...(judgeModel ? { judgeModel } : {}),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0) : [],
  };
}

const GRADER_NORMALIZERS: Record<string, (g: Record<string, unknown>) => Record<string, unknown>> = {
  contains: (g) => {
    const cs = g.case_sensitive ?? g.caseSensitive;
    return { type: 'contains', value: g.value, ...(cs !== undefined ? { caseSensitive: Boolean(cs) } : {}), ...(g.negate ? { negate: true } : {}) };
  },
  exact_match: (g) => ({ type: 'exact_match', expected: g.expected, ...(g.trim !== undefined ? { trim: Boolean(g.trim) } : {}) }),
  tool_called: (g) => {
    const minCount = optionalNumber(g.min_count ?? g.minCount);
    return { type: 'tool_called', toolName: g.tool_name ?? g.toolName, ...(minCount !== undefined ? { minCount } : {}) };
  },
  tool_not_called: (g) => ({ type: 'tool_not_called', toolName: g.tool_name ?? g.toolName }),
  skill_triggered: (g) => ({
    type: 'skill_triggered',
    skillSlug: g.skill_slug ?? g.skillSlug,
    expected: g.expected !== undefined ? Boolean(g.expected) : true,
  }),
  command: (g) => {
    const stdoutContains = optionalString(g.stdout_contains ?? g.stdoutContains);
    return {
      type: 'command',
      command: g.command,
      expectedExitCode: optionalNumber(g.expected_exit_code ?? g.expectedExitCode) ?? 0,
      ...(stdoutContains ? { stdoutContains } : {}),
    };
  },
  file_contains: (g) => ({ type: 'file_contains', path: g.path, value: g.value, ...(g.negate ? { negate: true } : {}) }),
  file_exists: (g) => ({ type: 'file_exists', path: g.path, ...(g.negate ? { negate: true } : {}) }),
  git_diff_matches: (g) => ({
    type: 'git_diff_matches',
    pattern: g.pattern,
    ...(optionalString(g.flags) ? { flags: g.flags } : {}),
    ...(g.negate ? { negate: true } : {}),
  }),
  regex: (g) => ({ type: 'regex', pattern: g.pattern, ...(optionalString(g.flags) ? { flags: g.flags } : {}), ...(g.negate ? { negate: true } : {}) }),
  llm_judge: (g) => {
    const judgeModel = optionalString(g.judge_model ?? g.judgeModel);
    return { type: 'llm_judge', rubric: g.rubric, ...(judgeModel ? { judgeModel } : {}) };
  },
};

function normalizeGrader(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const g = raw as Record<string, unknown>;
  const normalizer = typeof g.type === 'string' ? GRADER_NORMALIZERS[g.type] : undefined;
  if (!normalizer) return raw;
  return { ...(typeof g.id === 'string' ? { id: g.id } : {}), ...normalizer(g) };
}

type GraderByType<T extends EvalGraderSpec['type']> = Extract<EvalGraderSpec, { type: T }>;

const GRADER_SERIALIZERS: { [K in EvalGraderSpec['type']]: (grader: GraderByType<K>) => Record<string, unknown> } = {
  contains: (g) => ({
    type: 'contains',
    value: g.value,
    ...(g.caseSensitive !== undefined ? { case_sensitive: g.caseSensitive } : {}),
    ...(g.negate ? { negate: true } : {}),
  }),
  exact_match: (g) => ({ type: 'exact_match', expected: g.expected, ...(g.trim !== undefined ? { trim: g.trim } : {}) }),
  tool_called: (g) => ({ type: 'tool_called', tool_name: g.toolName, ...(g.minCount !== undefined ? { min_count: g.minCount } : {}) }),
  tool_not_called: (g) => ({ type: 'tool_not_called', tool_name: g.toolName }),
  skill_triggered: (g) => ({ type: 'skill_triggered', skill_slug: g.skillSlug, expected: g.expected }),
  command: (g) => ({
    type: 'command',
    command: g.command,
    ...(g.expectedExitCode !== 0 ? { expected_exit_code: g.expectedExitCode } : {}),
    ...(g.stdoutContains ? { stdout_contains: g.stdoutContains } : {}),
  }),
  file_contains: (g) => ({ type: 'file_contains', path: g.path, value: g.value, ...(g.negate ? { negate: true } : {}) }),
  file_exists: (g) => ({ type: 'file_exists', path: g.path, ...(g.negate ? { negate: true } : {}) }),
  git_diff_matches: (g) => ({ type: 'git_diff_matches', pattern: g.pattern, ...(g.flags ? { flags: g.flags } : {}), ...(g.negate ? { negate: true } : {}) }),
  regex: (g) => ({ type: 'regex', pattern: g.pattern, ...(g.flags ? { flags: g.flags } : {}), ...(g.negate ? { negate: true } : {}) }),
  json_schema: (g) => ({ type: 'json_schema', schema: g.schema }),
  llm_judge: (g) => ({ type: 'llm_judge', rubric: g.rubric, ...(g.judgeModel ? { judge_model: g.judgeModel } : {}) }),
  human: (g) => ({ type: 'human', instructions: g.instructions }),
};

function serializeGrader(grader: EvalGraderSpec): Record<string, unknown> {
  const serializer = GRADER_SERIALIZERS[grader.type] as (g: EvalGraderSpec) => Record<string, unknown>;
  return { ...(grader.id ? { id: grader.id } : {}), ...serializer(grader) };
}

function serializeThresholds(thresholds: EvalSuiteDefinition['thresholds']): Record<string, unknown> {
  return {
    ...(thresholds.minPassRate !== undefined ? { min_pass_rate: thresholds.minPassRate } : {}),
    ...(thresholds.minPassPowK !== undefined ? { min_pass_pow_k: thresholds.minPassPowK } : {}),
    ...(thresholds.maxCostUsd !== undefined ? { max_cost_usd: thresholds.maxCostUsd } : {}),
    ...(thresholds.timeoutMs !== undefined ? { timeout_ms: thresholds.timeoutMs } : {}),
  };
}

function serializeSandbox(sandbox: EvalSuiteDefinition['sandbox']): Record<string, unknown> {
  return {
    ...(sandbox.allowShell ? { allow_shell: true } : {}),
    ...(sandbox.allowedTools ? { allowed_tools: sandbox.allowedTools } : {}),
    ...(sandbox.allowNetwork ? { allow_network: true } : {}),
    ...(sandbox.copyFixtures === false ? { copy_fixtures: false } : {}),
  };
}

function parseTriggerTests(raw: unknown): { shouldTrigger: string[]; shouldNotTrigger: string[] } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const triggerRaw = raw as Record<string, unknown>;
  const yes = triggerRaw.should_trigger ?? triggerRaw.shouldTrigger;
  const no = triggerRaw.should_not_trigger ?? triggerRaw.shouldNotTrigger;
  return {
    shouldTrigger: Array.isArray(yes) ? (yes as string[]) : [],
    shouldNotTrigger: Array.isArray(no) ? (no as string[]) : [],
  };
}

export const PortableEvalSuiteCodec = {
  parseSuite(source: string, fallbackSlug: string): EvalSuiteDefinition {
    const raw = parseYamlObject(source);
    return EvalSuiteSchema.parse(snakeToCamelSuite(raw, fallbackSlug));
  },

  serializeSuite(suite: EvalSuiteDefinition): string {
    const thresholds = serializeThresholds(suite.thresholds);
    const sandbox = serializeSandbox(suite.sandbox);
    return serializeYamlObject({
      id: suite.id,
      name: suite.name,
      ...(suite.description ? { description: suite.description } : {}),
      target_type: suite.targetType,
      target_ref: suite.targetRef,
      mode: suite.mode,
      kind: suite.kind,
      trials: suite.trials,
      ...(Object.keys(thresholds).length > 0 ? { thresholds } : {}),
      ...(Object.keys(sandbox).length > 0 ? { sandbox } : {}),
      ...(suite.judgeModel ? { judge_model: suite.judgeModel } : {}),
      ...(suite.tags.length > 0 ? { tags: suite.tags } : {}),
    });
  },

  parseCase(source: string, fallbackSlug: string): EvalCaseDefinition {
    const { frontmatter, body } = parseFrontmatterMarkdown(source);
    const id = toDotAgentsSlug(String(frontmatter.id ?? fallbackSlug), 80, fallbackSlug);
    const triggerTests = parseTriggerTests(frontmatter.trigger_tests ?? frontmatter.triggerTests);
    const graders = Array.isArray(frontmatter.graders) ? frontmatter.graders.map(normalizeGrader) : [];
    const setup =
      frontmatter.setup && typeof frontmatter.setup === 'object' && !Array.isArray(frontmatter.setup)
        ? (frontmatter.setup as Record<string, unknown>)
        : undefined;
    return EvalCaseSchema.parse({
      id,
      title: optionalString(frontmatter.title)?.trim() || id,
      prompt: body.trim() || String(frontmatter.prompt ?? '').trim() || id,
      tags: Array.isArray(frontmatter.tags) ? frontmatter.tags.filter((t): t is string => typeof t === 'string') : [],
      ...(setup ? { setup } : {}),
      ...(triggerTests ? { triggerTests } : {}),
      compareSkillLift: Boolean(frontmatter.compare_skill_lift ?? frontmatter.compareSkillLift ?? false),
      graders,
    });
  },

  serializeCase(evalCase: EvalCaseDefinition): string {
    const frontmatter: Record<string, unknown> = {
      id: evalCase.id,
      title: evalCase.title,
      ...(evalCase.tags.length > 0 ? { tags: evalCase.tags } : {}),
      ...(evalCase.setup ? { setup: evalCase.setup } : {}),
      ...(evalCase.triggerTests
        ? {
            trigger_tests: {
              should_trigger: evalCase.triggerTests.shouldTrigger,
              should_not_trigger: evalCase.triggerTests.shouldNotTrigger,
            },
          }
        : {}),
      ...(evalCase.compareSkillLift ? { compare_skill_lift: true } : {}),
      ...(evalCase.graders.length > 0 ? { graders: evalCase.graders.map(serializeGrader) } : {}),
    };
    return serializeFrontmatterMarkdown(frontmatter, evalCase.prompt.trim());
  },
};
