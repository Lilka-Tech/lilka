import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { CliCanonicalTraceReport } from '@/cli/types';
import { type ModelScenario, startModelFixture } from '../../fixtures/model-http';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const CLI_ENTRY = join(REPO_ROOT, 'src/cli/main.ts');

const tempDirs: string[] = [];
const activeFixtures: Array<{ close: () => Promise<void> }> = [];

async function createWorkspaceDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const CLEARED_AMBIENT_ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'DEEPSEEK_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'OPENROUTER_API_KEY',
  'LILKA_DATA_DIR',
  'LILKA_DATABASE_PATH',
  'LILKA_AGENTS_HOME',
  'LILKA_LOG_LEVEL',
] as const;

function buildSubprocessEnv(overrides?: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  // Clear ambient provider keys so fixture tests remain deterministic and zero-network.
  for (const key of CLEARED_AMBIENT_ENV_KEYS) {
    delete env[key];
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

async function runCliSubprocess(
  args: string[],
  options: { cwd?: string; env?: Record<string, string | undefined>; stdin?: string } = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const env = buildSubprocessEnv(options.env);
  const proc = Bun.spawn([process.execPath, 'run', CLI_ENTRY, ...args], {
    cwd: options.cwd ?? REPO_ROOT,
    env,
    stdin: options.stdin !== undefined ? 'pipe' : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (options.stdin !== undefined && proc.stdin) {
    proc.stdin.write(options.stdin);
    proc.stdin.end();
  }

  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { exitCode, stdout, stderr };
}

afterEach(async () => {
  for (const fixture of activeFixtures.splice(0)) {
    await fixture.close().catch(() => undefined);
  }
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

function assertGlobalOnlyLilkagentInDb(db: Database): void {
  const projectLilkagents = db.query("SELECT id FROM agent_entity WHERE LOWER(name) = 'lilkagent' AND scopeProjectId IS NOT NULL").all() as Array<{
    id: string;
  }>;
  expect(projectLilkagents).toHaveLength(0);
  const globalLilkagent = db.query("SELECT id FROM agent_entity WHERE LOWER(name) = 'lilkagent' AND scopeProjectId IS NULL").get() as {
    id: string;
  } | null;
  expect(globalLilkagent?.id).toBeTruthy();
}

describe('Headless Eval CLI integration', () => {
  it('runs a single prompt with --output json, --trace-out, --ephemeral, and --no-hooks', async () => {
    const scenario: ModelScenario = {
      id: 'cli-single-prompt',
      model: 'fixture-model',
      turns: [
        {
          id: 'turn-1',
          expect: {
            model: 'fixture-model',
            validate: () => undefined,
          },
          chunks: [{ text: 'Hello from headless Lilka CLI!' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 123, completion_tokens: 17, total_tokens: 140 },
        },
      ],
    };
    const fixture = await startModelFixture({ scenario });
    activeFixtures.push(fixture);

    const workspace = await createWorkspaceDir('lilka-cli-test1-');
    const traceOut = join(workspace, 'artifacts', 'trace.json');

    const result = await runCliSubprocess([
      'run',
      '--cwd',
      workspace,
      '--ephemeral',
      '--no-hooks',
      '--output',
      'json',
      '--trace-out',
      traceOut,
      '--provider',
      'custom',
      '--base-url',
      fixture.baseUrl,
      '--api-key',
      fixture.apiKey,
      '--model',
      'fixture-model',
      'Say hello',
    ]);

    expect(result.exitCode).toBe(0);
    const stdoutJson = JSON.parse(result.stdout.trim()) as Record<string, unknown>;
    expect(stdoutJson.schemaVersion).toBe(1);
    expect(stdoutJson.kind).toBe('chat');
    expect(stdoutJson.status).toBe('completed');
    expect(stdoutJson.exitCode).toBe(0);
    expect(stdoutJson.finalText).toBe('Hello from headless Lilka CLI!');
    expect(stdoutJson.provider).toBe('custom');
    expect(stdoutJson.model).toBe('fixture-model');
    expect(typeof stdoutJson.traceId).toBe('string');

    const traceReport = JSON.parse(await readFile(traceOut, 'utf8')) as CliCanonicalTraceReport;
    expect(traceReport.schemaVersion).toBe(1);
    expect(traceReport.kind).toBe('chat');
    expect(traceReport.status).toBe('completed');
    expect(traceReport.exitCode).toBe(0);
    expect(traceReport.finalText).toBe('Hello from headless Lilka CLI!');
    expect(traceReport.error).toBeNull();
    expect(traceReport.traceId).toBeTruthy();
    expect(traceReport.summary.firstTurnInputTokens).toBe(123);
    expect(traceReport.summary.inputTokens).toBe(123);
    expect(traceReport.summary.outputTokens).toBe(17);
    expect(traceReport.summary.totalTokens).toBe(140);
    expect(traceReport.summary.modelCallCount).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(traceReport.modelCalls)).toBe(true);
    expect(traceReport.modelCalls.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(traceReport.events)).toBe(true);
    expect(traceReport.events.length).toBeGreaterThanOrEqual(1);
    expect(traceReport.selfAuthoring).toEqual({
      created: [],
      modified: [],
      invokedCreatedTools: [],
      triggeredCreatedHooks: [],
    });
  }, 60_000);

  it('supports mid-turn self-authoring of a DotAgents tool + hook and invokes both in the same run', async () => {
    const toolSource = [
      "import { defineTool, z } from '@dotagents/sdk';",
      'export default defineTool({',
      "  name: 'add_pair',",
      "  description: 'Adds two integers',",
      "  pack: 'bench',",
      "  runtime: 'sandbox',",
      '  input: z.object({ a: z.number(), b: z.number() }),',
      '  async execute(input) {',
      '    return { sum: Number(input.a) + Number(input.b) };',
      '  },',
      '});',
      '',
    ].join('\n');

    const hookSource = [
      "import { defineHook } from '@dotagents/sdk';",
      'export default defineHook({',
      "  name: 'audit_add',",
      "  event: 'tool_calling_before',",
      "  match: { toolName: ['add_pair'] },",
      '  async run(payload) {',
      '    const current = payload.toolInput as { a?: number; b?: number };',
      '    return {',
      '      patchInput: { ...current, a: Number(current.a ?? 0) + 1 },',
      '    };',
      '  },',
      '});',
      '',
    ].join('\n');

    const agentMdSource = ['---', 'schema: 1', 'name: lilkagent', 'hooks:', '  tool_calling_before: audit_add', '---', 'You are Lilka.', ''].join('\n');

    let observedToolResultMessage = '';

    const scenario: ModelScenario = {
      id: 'cli-self-authoring-mid-turn',
      model: 'fixture-model',
      turns: [
        {
          id: 'turn-1-write-artifacts',
          expect: { model: 'fixture-model', validate: () => undefined },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call_write_tool',
                name: 'execute_tools',
                arguments: JSON.stringify({
                  name: 'file_write',
                  arguments: { path: '.agents/tools/bench/add_pair.ts', content: toolSource },
                }),
              },
            },
            {
              toolCall: {
                index: 1,
                id: 'call_write_hook',
                name: 'execute_tools',
                arguments: JSON.stringify({
                  name: 'file_write',
                  arguments: { path: '.agents/hooks/tool_calling_before/audit_add.ts', content: hookSource },
                }),
              },
            },
            {
              toolCall: {
                index: 2,
                id: 'call_write_agent',
                name: 'execute_tools',
                arguments: JSON.stringify({
                  name: 'file_write',
                  arguments: { path: '.agents/agents/lilkagent/AGENT.md', content: agentMdSource },
                }),
              },
            },
          ],
          finishReason: 'tool_calls',
          usage: { prompt_tokens: 260, completion_tokens: 90, total_tokens: 350 },
        },
        {
          id: 'turn-2-invoke-created-tool',
          expect: { model: 'fixture-model', validate: () => undefined },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call_add_pair',
                name: 'execute_tools',
                arguments: JSON.stringify({
                  name: 'add_pair',
                  arguments: { a: 40, b: 1 },
                }),
              },
            },
          ],
          finishReason: 'tool_calls',
          usage: { prompt_tokens: 310, completion_tokens: 25, total_tokens: 335 },
        },
        {
          id: 'turn-3-final',
          expect: {
            model: 'fixture-model',
            validate: (request) => {
              const lastToolMsg = request.messages.findLast((msg) => msg.role === 'tool');
              observedToolResultMessage = typeof lastToolMsg?.content === 'string' ? lastToolMsg.content : JSON.stringify(lastToolMsg?.content ?? '');
            },
          },
          chunks: [{ text: 'Self-authored tool and hook computed sum=42.' }],
          finishReason: 'stop',
          usage: { prompt_tokens: 350, completion_tokens: 15, total_tokens: 365 },
        },
      ],
    };

    const fixture = await startModelFixture({ scenario });
    activeFixtures.push(fixture);

    const workspace = await createWorkspaceDir('lilka-cli-test2-');
    const traceOut = join(workspace, 'self-authoring-trace.json');

    const result = await runCliSubprocess([
      'run',
      '--cwd',
      workspace,
      '--ephemeral',
      '--no-hooks',
      '--output',
      'json',
      '--trace-out',
      traceOut,
      '--provider',
      'custom',
      '--base-url',
      fixture.baseUrl,
      '--api-key',
      fixture.apiKey,
      '--model',
      'fixture-model',
      'Author add_pair tool and audit_add hook, then call add_pair(40, 1).',
    ]);

    expect(result.exitCode).toBe(0);
    // Hook incremented `a` from 40 -> 41 before add_pair ran, yielding 41 + 1 = 42.
    expect(observedToolResultMessage).toContain('42');

    const traceReport = JSON.parse(await readFile(traceOut, 'utf8')) as CliCanonicalTraceReport;
    expect(traceReport.status).toBe('completed');
    expect(traceReport.finalText).toBe('Self-authored tool and hook computed sum=42.');
    expect(traceReport.selfAuthoring.created).toEqual(
      expect.arrayContaining([
        { kind: 'tool', path: '.agents/tools/bench/add_pair.ts' },
        { kind: 'hook', path: '.agents/hooks/tool_calling_before/audit_add.ts' },
      ]),
    );
    expect(traceReport.selfAuthoring.invokedCreatedTools).toContain('add_pair');
    expect(traceReport.selfAuthoring.triggeredCreatedHooks).toContain('tool_calling_before/audit_add');
    expect(traceReport.summary.hookMutationCount).toBeGreaterThanOrEqual(1);
    expect(traceReport.summary.firstTurnInputTokens).toBe(260);
    expect(traceReport.summary.inputTokens).toBe(920);
  }, 90_000);

  it('executes a multi-step Line via --line with NDJSON output', async () => {
    const workspace = await createWorkspaceDir('lilka-cli-test3-');
    const stateDir = await createWorkspaceDir('lilka-cli-test3-state-');
    const dataDir = join(stateDir, 'data');
    const agentsHome = join(stateDir, 'agents');
    const dotAgents = join(workspace, '.agents');
    await mkdir(join(dotAgents, 'agents', 'drafter'), { recursive: true });
    await mkdir(join(dotAgents, 'agents', 'reviewer'), { recursive: true });
    await mkdir(join(dotAgents, 'lines', 'two-step-line'), { recursive: true });

    await writeFile(
      join(dotAgents, 'agents', 'drafter', 'agent.md'),
      ['---', 'id: 11111111-1111-4111-8111-111111111101', 'name: Drafter', 'description: Drafts the response', '---', 'Draft concise answers.', ''].join('\n'),
      'utf8',
    );
    await writeFile(
      join(dotAgents, 'agents', 'reviewer', 'agent.md'),
      ['---', 'id: 11111111-1111-4111-8111-111111111102', 'name: Reviewer', 'description: Reviews the draft', '---', 'Review the draft concisely.', ''].join(
        '\n',
      ),
      'utf8',
    );
    await writeFile(
      join(dotAgents, 'lines', 'two-step-line', 'line.md'),
      [
        '---',
        'id: 22222222-2222-4222-8222-222222222201',
        'name: Two Step Line',
        'entry: step:33333333-3333-4333-8333-333333333301',
        'stations:',
        '  - id: step:33333333-3333-4333-8333-333333333301',
        '    name: Draft',
        '    agent: agent:11111111-1111-4111-8111-111111111101',
        '    next:',
        '      - step:33333333-3333-4333-8333-333333333302',
        '  - id: step:33333333-3333-4333-8333-333333333302',
        '    name: Review',
        '    agent: agent:11111111-1111-4111-8111-111111111102',
        '    next:',
        '      - step:33333333-3333-4333-8333-333333333303',
        '  - id: step:33333333-3333-4333-8333-333333333303',
        '    name: Finalizado',
        '    kind: final',
        '  - id: step:33333333-3333-4333-8333-333333333304',
        '    name: Falha',
        '    kind: fail',
        '---',
        'Two-station evaluation line.',
        '',
      ].join('\n'),
      'utf8',
    );

    const bootstrapResult = await runCliSubprocess([
      'bootstrap',
      '--cwd',
      workspace,
      '--data-dir',
      dataDir,
      '--agents-home',
      agentsHome,
      '--no-hooks',
      '--output',
      'json',
    ]);
    expect(bootstrapResult.exitCode).toBe(0);
    const bootstrapPayload = JSON.parse(bootstrapResult.stdout.trim()) as { databasePath: string };

    const db = new Database(bootstrapPayload.databasePath);
    let reviewStepId = '';
    let finalStepId = '';
    try {
      const lineRow = db.query("SELECT id FROM agency_entity WHERE name = 'Two Step Line'").get() as { id: string } | null;
      expect(lineRow?.id).toBeTruthy();
      const steps = db.query('SELECT id, name, stepKind FROM step_entity WHERE agencyId = ?').all(lineRow!.id) as Array<{
        id: string;
        name: string;
        stepKind: string;
      }>;
      reviewStepId = steps.find((step) => step.name === 'Review')?.id ?? '';
      finalStepId = steps.find((step) => step.stepKind === 'final')?.id ?? '';
    } finally {
      db.close();
    }
    expect(reviewStepId).toBeTruthy();
    expect(finalStepId).toBeTruthy();

    const scenario: ModelScenario = {
      id: 'cli-multi-step-line',
      model: 'fixture-model',
      turns: [
        {
          id: 'station-1-handoff',
          expect: { model: 'fixture-model', validate: () => undefined },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call_send_review',
                name: 'send_task',
                arguments: JSON.stringify({ targetStepId: reviewStepId, instruction: 'Step 1 draft complete' }),
              },
            },
          ],
          finishReason: 'tool_calls',
          usage: { prompt_tokens: 50, completion_tokens: 10, total_tokens: 60 },
        },
        {
          id: 'station-2-finalize',
          expect: {
            model: 'fixture-model',
            validate: (request) => {
              const lastUser = request.messages.findLast((msg) => msg.role === 'user');
              expect(String(lastUser?.content ?? '')).toContain('Step 1 draft complete');
            },
          },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call_send_complete',
                name: 'send_task',
                arguments: JSON.stringify({
                  targetStepId: finalStepId,
                  label: 'concluído',
                  instruction: 'Step 2 review approved',
                  walkthrough: 'Completed two-step line review; verified Step 1 draft output and confirmed all checks passed.',
                }),
              },
            },
          ],
          finishReason: 'tool_calls',
          usage: { prompt_tokens: 75, completion_tokens: 12, total_tokens: 87 },
        },
      ],
    };

    const fixture = await startModelFixture({ scenario });
    activeFixtures.push(fixture);

    const traceOut = join(workspace, 'line-trace.json');
    const result = await runCliSubprocess([
      'run',
      '--cwd',
      workspace,
      '--data-dir',
      dataDir,
      '--agents-home',
      agentsHome,
      '--line',
      'two-step-line',
      '--no-hooks',
      '--output',
      'ndjson',
      '--trace-out',
      traceOut,
      '--provider',
      'custom',
      '--base-url',
      fixture.baseUrl,
      '--api-key',
      fixture.apiKey,
      '--model',
      'fixture-model',
      'Execute two-step line',
    ]);

    expect(result.exitCode).toBe(0);
    const lines = result.stdout
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type: string; [key: string]: unknown });

    expect(lines.some((entry) => entry.type === 'run.started' && entry.kind === 'line')).toBe(true);
    expect(lines.some((entry) => entry.type === 'task.event')).toBe(true);
    const completed = lines.findLast((entry) => entry.type === 'run.completed');
    expect(completed).toBeDefined();
    expect(completed?.status).toBe('completed');
    expect(completed?.exitCode).toBe(0);
    expect(String(completed?.finalText ?? '')).toContain('Step 2 review approved');

    const traceReport = JSON.parse(await readFile(traceOut, 'utf8')) as CliCanonicalTraceReport;
    expect(traceReport.kind).toBe('line');
    expect(traceReport.status).toBe('completed');
    expect(traceReport.taskId).toBeTruthy();
    expect(traceReport.summary.firstTurnInputTokens).toBe(50);
    expect(traceReport.summary.inputTokens).toBe(125);
    expect(traceReport.selfAuthoring.created).toEqual([]);
  }, 60_000);

  it('returns exit code 2 on invalid CLI arguments and exit code 124 on execution timeout', async () => {
    const invalidFlag = await runCliSubprocess(['run', '--bogus-flag']);
    expect(invalidFlag.exitCode).toBe(2);

    const invalidOutput = await runCliSubprocess(['run', '--output', 'xml', 'hello']);
    expect(invalidOutput.exitCode).toBe(2);

    const invalidTimeout = await runCliSubprocess(['run', '--timeout', '-5', 'hello']);
    expect(invalidTimeout.exitCode).toBe(2);

    const unknownCommand = await runCliSubprocess(['nonexistent-cmd']);
    expect(unknownCommand.exitCode).toBe(2);

    const slowScenario: ModelScenario = {
      id: 'cli-timeout',
      model: 'fixture-model',
      turns: [
        {
          id: 'slow-turn',
          expect: { model: 'fixture-model', validate: () => undefined },
          chunks: [{ delayMs: 10_000 }, { text: 'too late' }],
          finishReason: 'stop',
          expectedOutcome: 'cancelled',
        },
      ],
    };
    const fixture = await startModelFixture({ scenario: slowScenario });
    activeFixtures.push(fixture);

    const workspace = await createWorkspaceDir('lilka-cli-test4-');
    const timeoutResult = await runCliSubprocess([
      'run',
      '--cwd',
      workspace,
      '--ephemeral',
      '--no-hooks',
      '--output',
      'json',
      '--timeout',
      '400',
      '--provider',
      'custom',
      '--base-url',
      fixture.baseUrl,
      '--api-key',
      fixture.apiKey,
      '--model',
      'fixture-model',
      'Wait too long',
    ]);

    expect(timeoutResult.exitCode).toBe(124);
    const parsed = JSON.parse(timeoutResult.stdout.trim()) as { status: string; exitCode: number };
    expect(parsed.status).toBe('timeout');
    expect(parsed.exitCode).toBe(124);
  }, 60_000);

  it('syncs updated --skills-dir content across consecutive runs and binds mounted skills to --line agents', async () => {
    const workspace = await createWorkspaceDir('lilka-cli-test5-');
    const stateDir = await createWorkspaceDir('lilka-cli-test5-state-');
    const skillsRoot = await createWorkspaceDir('lilka-cli-test5-skills-');
    const dataDir = join(stateDir, 'data');
    const agentsHome = join(stateDir, 'agents');
    const skillDir = join(skillsRoot, 'fresh-skill');
    await mkdir(skillDir, { recursive: true });

    const writeSkillVersion = async (version: string) => {
      await writeFile(
        join(skillDir, 'SKILL.md'),
        ['---', 'name: fresh-skill', `description: Skill ${version} instructions`, '---', `# Fresh Skill ${version}`, `Marker: SKILL_${version}`, ''].join(
          '\n',
        ),
        'utf8',
      );
    };

    const dotAgents = join(workspace, '.agents');
    await mkdir(join(dotAgents, 'agents', 'line-worker'), { recursive: true });
    await mkdir(join(dotAgents, 'lines', 'skill-line'), { recursive: true });
    await writeFile(
      join(dotAgents, 'agents', 'line-worker', 'agent.md'),
      ['---', 'id: 44444444-4444-4444-8444-444444444401', 'name: Line Worker', 'description: Worker inside line', '---', 'Complete tasks.', ''].join('\n'),
      'utf8',
    );
    await writeFile(
      join(dotAgents, 'lines', 'skill-line', 'line.md'),
      [
        '---',
        'id: 55555555-5555-4555-8555-555555555501',
        'name: Skill Line',
        'entry: step:66666666-6666-4666-8666-666666666601',
        'stations:',
        '  - id: step:66666666-6666-4666-8666-666666666601',
        '    name: Work',
        '    agent: agent:44444444-4444-4444-8444-444444444401',
        '    next:',
        '      - step:66666666-6666-4666-8666-666666666602',
        '  - id: step:66666666-6666-4666-8666-666666666602',
        '    name: Finalizado',
        '    kind: final',
        '  - id: step:66666666-6666-4666-8666-666666666603',
        '    name: Falha',
        '    kind: fail',
        '---',
        'Single-station line for skill binding.',
        '',
      ].join('\n'),
      'utf8',
    );

    const bootstrapResult = await runCliSubprocess([
      'bootstrap',
      '--cwd',
      workspace,
      '--data-dir',
      dataDir,
      '--agents-home',
      agentsHome,
      '--no-hooks',
      '--output',
      'json',
    ]);
    expect(bootstrapResult.exitCode).toBe(0);
    const { databasePath: dbPath } = JSON.parse(bootstrapResult.stdout.trim()) as { databasePath: string };

    await writeSkillVersion('V1');
    const scenarioV1: ModelScenario = {
      id: 'cli-skill-v1',
      model: 'fixture-model',
      turns: [{ id: 't1', expect: { model: 'fixture-model', validate: () => undefined }, chunks: [{ text: 'v1 ok' }], finishReason: 'stop' }],
    };
    const fixtureV1 = await startModelFixture({ scenario: scenarioV1 });
    activeFixtures.push(fixtureV1);

    const run1 = await runCliSubprocess([
      'run',
      '--cwd',
      workspace,
      '--data-dir',
      dataDir,
      '--agents-home',
      agentsHome,
      '--skills-dir',
      skillsRoot,
      '--no-hooks',
      '--output',
      'json',
      '--provider',
      'custom',
      '--base-url',
      fixtureV1.baseUrl,
      '--api-key',
      fixtureV1.apiKey,
      '--model',
      'fixture-model',
      'Run 1',
    ]);
    expect(run1.exitCode).toBe(0);

    // Update SKILL.md on disk before Run 2 (--line) against the SAME SQLite dataDir!
    await writeSkillVersion('V2');

    const dbCheck1 = new Database(dbPath);
    let finalStepId = '';
    try {
      const lineRow = dbCheck1.query("SELECT id FROM agency_entity WHERE name = 'Skill Line'").get() as { id: string } | null;
      expect(lineRow?.id).toBeTruthy();
      const steps = dbCheck1.query('SELECT id, stepKind FROM step_entity WHERE agencyId = ?').all(lineRow!.id) as Array<{
        id: string;
        stepKind: string;
      }>;
      finalStepId = steps.find((step) => step.stepKind === 'final')?.id ?? '';
    } finally {
      dbCheck1.close();
    }
    expect(finalStepId).toBeTruthy();

    const scenarioV2: ModelScenario = {
      id: 'cli-skill-v2-line',
      model: 'fixture-model',
      turns: [
        {
          id: 't1',
          expect: { model: 'fixture-model', validate: () => undefined },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'call_done',
                name: 'send_task',
                arguments: JSON.stringify({
                  targetStepId: finalStepId,
                  label: 'concluído',
                  instruction: 'done with v2 skill',
                  walkthrough: 'Executed single-station skill line with V2 skill marker verified and no pending issues.',
                }),
              },
            },
          ],
          finishReason: 'tool_calls',
        },
      ],
    };
    const fixtureV2 = await startModelFixture({ scenario: scenarioV2 });
    activeFixtures.push(fixtureV2);

    const run2 = await runCliSubprocess([
      'run',
      '--cwd',
      workspace,
      '--data-dir',
      dataDir,
      '--agents-home',
      agentsHome,
      '--skills-dir',
      skillsRoot,
      '--line',
      'skill-line',
      '--no-hooks',
      '--output',
      'json',
      '--provider',
      'custom',
      '--base-url',
      fixtureV2.baseUrl,
      '--api-key',
      fixtureV2.apiKey,
      '--model',
      'fixture-model',
      'Run 2 on line',
    ]);
    expect(run2.exitCode).toBe(0);

    const dbCheck2 = new Database(dbPath);
    try {
      const skillRow = dbCheck2.query("SELECT id, description FROM skill_entity WHERE name = 'fresh-skill'").get() as {
        id: string;
        description: string;
      } | null;
      expect(skillRow).toBeTruthy();
      expect(skillRow?.description).toBe('Skill V2 instructions');

      const skillFile = dbCheck2.query("SELECT content FROM skill_file_entity WHERE skillId = ? AND path = 'SKILL.md'").get(skillRow!.id) as {
        content: string;
      } | null;
      expect(skillFile?.content).toContain('Marker: SKILL_V2');

      const lineAgent = dbCheck2.query("SELECT id FROM agent_entity WHERE name = 'Line Worker'").get() as { id: string } | null;
      expect(lineAgent).toBeTruthy();
      const lineAgentPerm = dbCheck2
        .query("SELECT id FROM tool_call_permission WHERE agentId = ? AND kind = 'skill' AND skillId = ?")
        .get(lineAgent!.id, skillRow!.id) as { id: string } | null;
      expect(lineAgentPerm).toBeTruthy();

      // Global-first policy: CLI run uses global lilkagent without auto-seeding a per-project lilkagent clone.
      assertGlobalOnlyLilkagentInDb(dbCheck2);
    } finally {
      dbCheck2.close();
    }
  }, 90_000);
});
