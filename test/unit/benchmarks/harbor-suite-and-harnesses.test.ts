import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { loadBaselineRuns, resolveBaselinePath, saveBaselineRuns } from '../../benchmarks/adapters/baseline-cache';
import { normalizeOpenAIModelName } from '../../benchmarks/adapters/gemini-bridge-openai';
import { startGeminiProtocolBridge } from '../../benchmarks/adapters/gemini-protocol-bridge';
import {
  buildHarnessInvocation,
  buildMetricsFromGeminiCliOutput,
  checkHarnessBinaryAvailability,
  isLilkaHarness,
  isNativeGeminiHarness,
  LILKA_OUTER_TIMEOUT_GRACE_MS,
  loadHardSuite,
  parseRunnerConfig,
  resolveOuterTimeoutMs,
  resolveSuitePath,
  stripZeroTimeoutFlag,
} from '../../benchmarks/adapters/multi-harness-runner';
import { normalizeInputPayload } from '../../benchmarks/analyze';
import {
  buildContainerScript,
  buildDockerRunCommand,
  buildLinuxCliTarball,
  parseBuildTarballArgs,
  resolveTarballOutputPaths,
} from '../../benchmarks/harbor/build-linux-cli-tarball';
import { buildHarborRunPlan, LILKA_HARBOR_IMPORT_PATH, loadHarborManifest, normalizeHarborJobDirectory } from '../../benchmarks/harbor/harbor-suite-helpers';
import { buildHarborChildEnv, parseHarborSuiteArgs, resolveDockerHostEnv, runHarborSuite } from '../../benchmarks/harbor/run-harbor-suite';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('P2 config.yaml model tiers, Wave 2/3 harnesses, and hard datasets', () => {
  it('registers weak/workhorse/frontier model tiers on all models', () => {
    const raw = parseYaml(readFileSync(path.resolve('test/benchmarks/config.yaml'), 'utf8')) as {
      models: Record<string, { tier?: string; input_per_1m: number; output_per_1m: number }>;
    };

    expect(raw.models['gemini-2.5-flash-lite']?.tier).toBe('weak');
    expect(raw.models['gemini-3.5-flash-lite']?.tier).toBe('weak');
    expect(raw.models['gemini-3-flash-preview']?.tier).toBe('workhorse');
    expect(raw.models['gemini-3.1-pro-preview']?.tier).toBe('frontier');
    const missingTiers = Object.entries(raw.models)
      .filter(([, entry]) => !['weak', 'workhorse', 'frontier'].includes(entry.tier ?? ''))
      .map(([id]) => id);
    expect(missingTiers).toEqual([]);
  });

  it('registers controlled Wave 2 & 3 harnesses with symmetric persistence paths and new datasets', () => {
    const raw = parseYaml(readFileSync(path.resolve('test/benchmarks/config.yaml'), 'utf8')) as {
      harnesses: Record<string, { comparison_group: string; persistence_paths: string[] }>;
      layers: {
        layer1_harbor: { datasets: Record<string, unknown>; harnesses: string[] };
        layer2_stateful: { datasets: Record<string, unknown>; symmetric_persistence: Record<string, string[]> };
      };
    };

    const expectedPersistence: Record<string, string> = {
      'gemini-cli': '.gemini/',
      aider: '.aider.conf.yml',
      goose: '.goose/',
      openhands: '.openhands/',
      cline: '.clinerules/',
    };
    for (const [harness, expectedPath] of Object.entries(expectedPersistence)) {
      expect(raw.harnesses[harness]?.comparison_group).toBe('controlled_same_model');
      expect(raw.harnesses[harness]?.persistence_paths).toContain(expectedPath);
      expect(raw.layers.layer2_stateful.symmetric_persistence[harness]).toContain(expectedPath);
    }

    expect(raw.layers.layer1_harbor.datasets['terminal-bench@2.0-hard']).toBeDefined();
    expect(raw.layers.layer1_harbor.datasets['swe-bench-pro-public-hard']).toBeDefined();
    expect(raw.layers.layer1_harbor.datasets['featurebench-subset']).toBeDefined();
    expect(raw.layers.layer2_stateful.datasets['hard-stateful-v2']).toBeDefined();
  });
});

describe('P2 multi-harness-runner Wave 2 adapters and suite wiring', () => {
  it('builds isolated invocations for gemini-cli, aider, goose, and production lilka-meta', () => {
    const tmp = makeTempDir('p2-invocations-');
    const common = {
      model: 'gemini-3-flash-preview',
      apiKey: 'fake-gemini-key',
      bridgeUrl: 'http://127.0.0.1:44444',
      repoDir: path.join(tmp, 'repo'),
      harnessHome: path.join(tmp, 'home'),
      traceOutPath: path.join(tmp, 'trace.json'),
      timeoutMs: 180_000,
      prompt: 'Implement feature X',
    };

    // gemini-cli: native API key, headless JSON, pre-seeded settings.json
    const geminiCli = buildHarnessInvocation({ ...common, harness: 'gemini-cli' });
    expect(isNativeGeminiHarness('gemini-cli')).toBe(true);
    expect(geminiCli.command.slice(0, 3)).toEqual(['bunx', '-y', '@google/gemini-cli']);
    expect(geminiCli.command).toContain('--yolo');
    expect(geminiCli.command).toContain('--output-format');
    expect(geminiCli.command).toContain('json');
    expect(geminiCli.env.GEMINI_API_KEY).toBe('fake-gemini-key');
    expect(geminiCli.env.GEMINI_CLI_TRUST_WORKSPACE).toBe('true');
    const settingsPath = path.join(geminiCli.env.HOME, '.gemini', 'settings.json');
    expect(existsSync(settingsPath)).toBe(true);
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).security.auth.selectedType).toBe('gemini-api-key');

    // aider: OpenAI-compat bridge, non-streaming, no auto-commits
    const aider = buildHarnessInvocation({ ...common, harness: 'aider' });
    expect(aider.command[0]).toBe('aider');
    expect(aider.command).toContain('--yes-always');
    expect(aider.command).toContain('--no-auto-commits');
    expect(aider.command).toContain('--no-stream');
    expect(aider.command).toContain('openai/gemini-3-flash-preview');
    expect(aider.env.OPENAI_API_BASE).toBe('http://127.0.0.1:44444/v1');
    expect(aider.env.OPENAI_API_KEY).toBe('bench-local-bridge');

    // goose: OpenAI-compat bridge, headless stream-json, keyring disabled
    const goose = buildHarnessInvocation({ ...common, harness: 'goose' });
    expect(goose.command.slice(0, 3)).toEqual(['goose', 'run', '--text']);
    expect(goose.command).toContain('--no-session');
    expect(goose.command).toContain('stream-json');
    expect(goose.env.GOOSE_PROVIDER).toBe('openai');
    expect(goose.env.GOOSE_MODEL).toBe('gemini-3-flash-preview');
    expect(goose.env.GOOSE_DISABLE_KEYRING).toBe('1');
    expect(goose.env.OPENAI_HOST).toBe('http://127.0.0.1:44444');

    // lilka-meta is the sole Lilka harness (no --tool-delivery, no --skills-dir override)
    expect(isLilkaHarness('lilka-meta')).toBe(true);
    expect(isLilkaHarness('lilka-base')).toBe(false);
    expect(isLilkaHarness('lilka-line')).toBe(false);
    expect(resolveOuterTimeoutMs('lilka-meta', 180_000)).toBe(180_000 + LILKA_OUTER_TIMEOUT_GRACE_MS);

    const lilkaMeta = buildHarnessInvocation({ ...common, harness: 'lilka-meta', env: {} });
    expect(lilkaMeta.command).toContain('--no-hooks');
    expect(lilkaMeta.command).not.toContain('--tool-delivery');
    expect(lilkaMeta.command).not.toContain('--skills-dir');
  });

  it('parses gemini-cli headless JSON stats accurately and detects missing binaries cleanly', () => {
    const metrics = buildMetricsFromGeminiCliOutput({
      exitCode: 0,
      timedOut: false,
      startedAtMs: 1_000,
      durationMs: 2_500,
      stderr: '',
      stdout: JSON.stringify({
        session_id: 's1',
        response: 'Done',
        stats: {
          models: {
            'gemini-3-flash-preview': {
              api: { totalRequests: 2, totalErrors: 1, totalLatencyMs: 1_200 },
              tokens: { input: 300, prompt: 400, candidates: 80, cached: 100, thoughts: 20 },
            },
          },
          tools: { totalCalls: 5, totalSuccess: 4, totalFail: 1, totalDurationMs: 600 },
        },
      }),
    });

    expect(metrics.agentClaimedSuccess).toBe(true);
    expect(metrics.inputTokens).toBe(400);
    expect(metrics.cachedInputTokens).toBe(100);
    expect(metrics.outputTokens).toBe(100);
    expect(metrics.reasoningTokens).toBe(20);
    expect(metrics.modelCallCount).toBe(2);
    expect(metrics.toolCallCount).toBe(5);
    expect(metrics.toolErrorCount).toBe(1);
    expect(metrics.llmWaitMs).toBe(1_200);
    expect(metrics.toolExecMs).toBe(600);
    expect(metrics.bootMs).toBe(700);
    expect(metrics.retryCount).toBe(1);

    const missingGoose = checkHarnessBinaryAvailability('goose', () => null);
    expect(missingGoose.available).toBe(false);
    expect(missingGoose.installHint).toContain('brew install block-goose-cli');
  });

  it('wires --suite hard-stateful-v2 shorthand with default 10 tasks while preserving hard-stateful', async () => {
    const v2Cfg = parseRunnerConfig(['--suite', 'hard-stateful-v2'], {});
    expect(v2Cfg.suitePath).toBe(path.resolve('test/benchmarks/suites/hard-stateful-v2/suite.ts'));
    expect(v2Cfg.maxTasks).toBe(10);

    const v1Cfg = parseRunnerConfig(['--suite', 'hard-stateful'], {});
    expect(v1Cfg.suitePath).toBe(path.resolve('test/benchmarks/suites/hard-stateful/suite.ts'));
    expect(v1Cfg.maxTasks).toBe(6);
    expect(resolveSuitePath('hard-stateful-v2')).toBe(v2Cfg.suitePath);

    const loadedV2 = await loadHardSuite('hard-stateful-v2');
    expect(loadedV2.suiteId).toBe('hard-stateful-v2');
    expect(loadedV2.tasks).toHaveLength(10);
  });

  it('supports --timeout-ms 0 and --no-timeout as uncapped wall clock and strips --timeout 0 from CLI args', () => {
    const uncappedCfg = parseRunnerConfig(['--timeout-ms', '0', '--harnesses', 'lilka-meta'], {});
    expect(uncappedCfg.timeoutMs).toBe(0);
    expect(resolveOuterTimeoutMs('lilka-meta', 0)).toBe(0);
    expect(resolveOuterTimeoutMs('claude-code', 0)).toBe(0);

    const noTimeoutCfg = parseRunnerConfig(['--no-timeout'], {});
    expect(noTimeoutCfg.timeoutMs).toBe(0);

    const stripped = stripZeroTimeoutFlag(['lilka', 'run', '--timeout', '0', '--prompt', 'hi'], 0);
    expect(stripped).toEqual(['lilka', 'run', '--prompt', 'hi']);
    expect(stripZeroTimeoutFlag(['lilka', 'run', '--timeout', '60000'], 60_000)).toEqual(['lilka', 'run', '--timeout', '60000']);
  });

  it('normalizes provider-prefixed model names and non-streaming chat payloads in gemini-bridge-openai', async () => {
    expect(normalizeOpenAIModelName('openai/gemini-3-flash-preview')).toBe('gemini-3-flash-preview');
    expect(normalizeOpenAIModelName('google/gemini-2.5-flash-lite')).toBe('gemini-2.5-flash-lite');
    expect(normalizeOpenAIModelName('gemini-3.1-pro-preview')).toBe('gemini-3.1-pro-preview');

    let requestedEndpoint = '';
    const bridge = startGeminiProtocolBridge({
      apiKey: 'fake',
      fetchImpl: async (input) => {
        requestedEndpoint = String(input);
        return Response.json({
          candidates: [{ content: { role: 'model', parts: [{ text: 'OK_FROM_BRIDGE' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5 },
        });
      },
    });
    try {
      const res = await fetch(`${bridge.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'openai/gemini-2.5-flash-lite',
          stream: false,
          messages: [
            { role: 'user', content: 'Hi' },
            { role: 'function', name: 'lookup', content: '{"ok":true}' },
          ],
        }),
      });
      expect(res.status).toBe(200);
      expect(requestedEndpoint).toContain('/models/gemini-2.5-flash-lite:generateContent');
      const body = (await res.json()) as { choices: Array<{ message: { content: string } }> };
      expect(body.choices[0]?.message.content).toBe('OK_FROM_BRIDGE');
    } finally {
      bridge.close();
    }
  });
});

describe('P2 Harbor curated manifests and run-harbor-suite runner', () => {
  it('validates all three curated manifests with real non-empty task lists and budgets', () => {
    const tb = loadHarborManifest('terminal-bench-2.0-hard');
    expect(tb.dataset).toBe('terminal-bench@2.0');
    expect(tb.tasks.length).toBeGreaterThanOrEqual(15);
    expect(tb.tasks.length).toBeLessThanOrEqual(20);
    expect(tb.unrestrictedFs).toBe(true);

    const swe = loadHarborManifest('swe-bench-pro-hard');
    expect(swe.dataset).toBe('swebenchpro@1.0');
    expect(swe.tasks.length).toBeGreaterThanOrEqual(15);
    expect(swe.tasks.every((t) => t.id.startsWith('instance_'))).toBe(true);

    const fb = loadHarborManifest('featurebench-subset');
    expect(fb.dataset).toBe('featurebench-lite@1.0');
    expect(fb.tasks.length).toBe(15);
    expect(fb.tasks.some((t) => t.id.endsWith('.lv2'))).toBe(true);
  });

  it('supports --dry-run even when Docker daemon is down and builds lilka-meta + peer Harbor commands', () => {
    const tmp = makeTempDir('p2-harbor-dryrun-');
    const outPath = path.join(tmp, 'dry-run-report.json');
    const options = parseHarborSuiteArgs([
      '--manifest',
      'terminal-bench-2.0-hard',
      '--harnesses',
      'lilka-meta,claude-code,codex,opencode,gemini-cli,aider,goose,openhands,cline',
      '--model',
      'google/gemini-3-flash-preview',
      '--max-tasks',
      '4',
      '--repeats-k',
      '1',
      '--jobs-dir',
      path.join(tmp, 'jobs'),
      '--out',
      outPath,
      '--dry-run',
    ]);

    const report = runHarborSuite(options, {
      preflightFn: () => ({
        harborAvailable: true,
        harborVersion: '0.31.0',
        dockerAvailable: false,
        dockerMessage: 'Docker daemon is not running',
      }),
    });

    expect(report.dryRun).toBe(true);
    expect(report.plans).toHaveLength(9);
    expect(existsSync(outPath)).toBe(true);

    const lilkaMetaPlan = report.plans.find((p) => p.harness === 'lilka-meta')!;
    expect(lilkaMetaPlan.command).toContain('--agent');
    expect(lilkaMetaPlan.command).toContain(LILKA_HARBOR_IMPORT_PATH);
    expect(lilkaMetaPlan.command).toContain('mode=meta');
    expect(lilkaMetaPlan.command.join(' ')).not.toContain('tool_delivery');
    expect(lilkaMetaPlan.command.join(' ')).not.toContain('skills_dir');

    const clinePlan = report.plans.find((p) => p.harness === 'cline')!;
    expect(clinePlan.harborAgent).toBe('cline-cli');
    expect(clinePlan.command).toContain('cline-cli');

    const openhandsPlan = report.plans.find((p) => p.harness === 'openhands')!;
    expect(openhandsPlan.harborAgent).toBe('openhands');

    // Removed Lilka variants are rejected cleanly
    expect(() =>
      buildHarborRunPlan({
        harness: 'lilka-base',
        manifest: loadHarborManifest('featurebench-subset'),
        taskIds: ['pandas-dev__pandas.82fa2715.test_iceberg.85771c70.lv2'],
        provider: 'google',
        model: 'gemini-3-flash-preview',
        repeatsK: 1,
        concurrency: 1,
        jobsDir: path.join(tmp, 'jobs'),
        timeoutMultiplier: 1,
        maxUsdPerTask: 2.5,
      }),
    ).toThrow(/Unsupported Harbor harness/);
  });

  it('normalizes Harbor trial result.json files, enforces max_usd_total budget caps, and caches peer baselines while always running lilka-meta fresh', () => {
    const tmp = makeTempDir('p2-harbor-norm-');
    const jobsDir = path.join(tmp, 'jobs');
    const baselinesDir = path.join(tmp, 'baselines');
    const outPath = path.join(tmp, 'normalized-report.json');

    const options = parseHarborSuiteArgs([
      '--manifest',
      'terminal-bench-2.0-hard',
      '--harnesses',
      'lilka-meta,aider',
      '--model',
      'google/gemini-3-flash-preview',
      '--max-tasks',
      '1',
      '--repeats-k',
      '1',
      '--max-usd-total',
      '0.50',
      '--jobs-dir',
      jobsDir,
      '--baselines-dir',
      baselinesDir,
      '--out',
      outPath,
    ]);

    const writeTrial = (jobDir: string, costUsd: number) => {
      const trialDir = path.join(jobDir, 'trials', 'fix-ocaml-gc__0');
      mkdirSync(trialDir, { recursive: true });
      writeFileSync(
        path.join(trialDir, 'result.json'),
        JSON.stringify({
          task_name: 'fix-ocaml-gc',
          trial_index: 0,
          started_at: '2026-12-22T10:00:00Z',
          finished_at: '2026-12-22T10:01:00Z',
          verifier_result: { rewards: { reward: 1 } },
          agent_result: {
            n_input_tokens: 100_000,
            n_cache_tokens: 50_000,
            n_output_tokens: 10_000,
            cost_usd: costUsd,
            metadata: {
              lilka_meta: {
                exit_code: 0,
                first_turn_input_tokens: 4_500,
                model_call_count: 5,
                tool_call_count: 12,
                tool_error_count: 1,
                artifacts_created: 2,
                artifacts_invoked: 2,
                duration_ms: 60_000,
              },
            },
          },
        }),
        'utf8',
      );
    };

    const report = runHarborSuite(options, {
      preflightFn: () => ({
        harborAvailable: true,
        harborVersion: '0.31.0',
        dockerAvailable: true,
        dockerMessage: 'Docker daemon ready',
      }),
      execPlanFn: (plan) => {
        writeTrial(plan.jobDir, 0.6);
        return { exitCode: 0, stderr: '' };
      },
    });

    expect(report.executions[0]?.status).toBe('completed');
    expect(report.executions[1]?.status).toBe('skipped_budget');
    expect(report.budget.budgetExceeded).toBe(true);
    expect(report.runs).toHaveLength(1);
    expect(report.runs[0]?.passed).toBe(true);
    expect(report.runs[0]?.artifactsCreated).toBe(2);
    // lilka-meta is NEVER saved into the baseline cache
    expect(existsSync(resolveBaselinePath('terminal-bench-2.0-hard', 'gemini-3-flash-preview', 'lilka-meta', baselinesDir))).toBe(false);

    // Confirm analyze.ts ingests the report directly
    const ingested = normalizeInputPayload(report);
    expect(ingested).toHaveLength(1);
    expect(ingested[0]).toMatchObject({
      harness: 'lilka-meta',
      layer: 'layer1_harbor',
      dataset: 'terminal-bench@2.0',
      taskId: 'fix-ocaml-gc',
      passed: true,
      inputTokens: 100_000,
      cachedInputTokens: 50_000,
      outputTokens: 10_000,
      costUsdOverride: 0.6,
    });

    const directDirRecords = normalizeHarborJobDirectory(report.plans[0]!.jobDir, {
      harness: 'lilka-meta',
      dataset: 'terminal-bench@2.0',
      provider: 'google',
      model: 'gemini-3-flash-preview',
    });
    expect(directDirRecords).toHaveLength(1);

    // Cache write on miss for peer harness (aider), then cache hit on second run while lilka-meta still runs fresh
    const executedFirst: string[] = [];
    const firstPeerRun = runHarborSuite(
      parseHarborSuiteArgs([
        '--manifest',
        'terminal-bench-2.0-hard',
        '--harnesses',
        'lilka-meta,aider',
        '--model',
        'google/gemini-3-flash-preview',
        '--max-tasks',
        '1',
        '--repeats-k',
        '1',
        '--jobs-dir',
        path.join(tmp, 'jobs-cache-1'),
        '--baselines-dir',
        baselinesDir,
        '--out',
        path.join(tmp, 'cache-run-1.json'),
      ]),
      {
        preflightFn: () => ({ harborAvailable: true, harborVersion: '0.31.0', dockerAvailable: true, dockerMessage: 'ready' }),
        execPlanFn: (plan) => {
          executedFirst.push(plan.harness);
          writeTrial(plan.jobDir, 0.1);
          return { exitCode: 0, stderr: '' };
        },
      },
    );
    expect(executedFirst).toEqual(['lilka-meta', 'aider']);
    expect(firstPeerRun.executions.map((e) => e.status)).toEqual(['completed', 'completed']);
    expect(
      loadBaselineRuns({
        suiteId: 'terminal-bench-2.0-hard',
        model: 'gemini-3-flash-preview',
        harness: 'aider',
        minTasks: 1,
        baselinesDir,
      })?.runs,
    ).toHaveLength(1);

    const executedSecond: string[] = [];
    const secondRun = runHarborSuite(
      parseHarborSuiteArgs([
        '--manifest',
        'terminal-bench-2.0-hard',
        '--harnesses',
        'lilka-meta,aider',
        '--model',
        'google/gemini-3-flash-preview',
        '--max-tasks',
        '1',
        '--repeats-k',
        '1',
        '--jobs-dir',
        path.join(tmp, 'jobs-cache-2'),
        '--baselines-dir',
        baselinesDir,
        '--out',
        path.join(tmp, 'cache-run-2.json'),
      ]),
      {
        preflightFn: () => ({ harborAvailable: true, harborVersion: '0.31.0', dockerAvailable: true, dockerMessage: 'ready' }),
        execPlanFn: (plan) => {
          executedSecond.push(plan.harness);
          writeTrial(plan.jobDir, 0.1);
          return { exitCode: 0, stderr: '' };
        },
      },
    );
    expect(executedSecond).toEqual(['lilka-meta']);
    expect(secondRun.executions.map((e) => e.status)).toEqual(['completed', 'cached']);
    expect(secondRun.runs).toHaveLength(2);

    // --force-rerun bypasses baseline cache for aider
    const executedForced: string[] = [];
    const forcedRun = runHarborSuite(
      parseHarborSuiteArgs([
        '--manifest',
        'terminal-bench-2.0-hard',
        '--harnesses',
        'lilka-meta,aider',
        '--model',
        'google/gemini-3-flash-preview',
        '--max-tasks',
        '1',
        '--repeats-k',
        '1',
        '--force-rerun',
        '--jobs-dir',
        path.join(tmp, 'jobs-cache-3'),
        '--baselines-dir',
        baselinesDir,
        '--out',
        path.join(tmp, 'cache-run-3.json'),
      ]),
      {
        preflightFn: () => ({ harborAvailable: true, harborVersion: '0.31.0', dockerAvailable: true, dockerMessage: 'ready' }),
        execPlanFn: (plan) => {
          executedForced.push(plan.harness);
          writeTrial(plan.jobDir, 0.1);
          return { exitCode: 0, stderr: '' };
        },
      },
    );
    expect(executedForced).toEqual(['lilka-meta', 'aider']);
    expect(forcedRun.executions.map((e) => e.status)).toEqual(['completed', 'completed']);

    // Manual cache file for lilka-meta is still ignored
    saveBaselineRuns({
      suiteId: 'terminal-bench-2.0-hard',
      model: 'gemini-3-flash-preview',
      harness: 'aider',
      runs: firstPeerRun.runs.filter((r) => r.harness === 'aider'),
      baselinesDir,
    });
    expect(
      loadBaselineRuns({
        suiteId: 'terminal-bench-2.0-hard',
        model: 'gemini-3-flash-preview',
        harness: 'lilka-meta',
        minTasks: 1,
        baselinesDir,
      }),
    ).toBeNull();

    // Quota / HTTP 429 and all-zero-token startup crash batches must never poison the baseline cache
    expect(
      saveBaselineRuns({
        suiteId: 'hard-stateful',
        model: 'gemini-3.1-pro-preview',
        harness: 'goose',
        runs: [{ taskId: 'h1', passed: false, inputTokens: 100, outputTokens: 0, error: 'Gemini HTTP 429: Quota exceeded' }],
        baselinesDir,
      }),
    ).toBeNull();
    expect(
      saveBaselineRuns({
        suiteId: 'hard-stateful',
        model: 'gemini-3.1-pro-preview',
        harness: 'codex',
        runs: [{ taskId: 'h1', passed: false, inputTokens: 0, outputTokens: 0, agentExitCode: 1, error: 'crash' }],
        baselinesDir,
      }),
    ).toBeNull();
  });

  it('supports --max-usd-total 0 (uncapped), --timeout-ms 0, and Colima Docker socket auto-detection', () => {
    const tmp = makeTempDir('p2-harbor-uncapped-');
    const jobsDir = path.join(tmp, 'jobs');
    const baselinesDir = path.join(tmp, 'baselines');
    const outPath = path.join(tmp, 'uncapped-report.json');

    const options = parseHarborSuiteArgs([
      '--manifest',
      'terminal-bench-2.0-hard',
      '--harnesses',
      'lilka-meta,aider',
      '--model',
      'google/gemini-3-flash-preview',
      '--max-tasks',
      '1',
      '--repeats-k',
      '1',
      '--max-usd-total',
      '0',
      '--timeout-ms',
      '0',
      '--jobs-dir',
      jobsDir,
      '--baselines-dir',
      baselinesDir,
      '--out',
      outPath,
    ]);

    expect(options.maxUsdTotal).toBe(0);
    expect(options.timeoutMs).toBe(0);

    const executed: string[] = [];
    const report = runHarborSuite(options, {
      preflightFn: () => ({
        harborAvailable: true,
        harborVersion: '0.31.0',
        dockerAvailable: true,
        dockerMessage: 'Docker daemon ready via Colima',
        dockerHost: 'unix:///Users/tester/.colima/default/docker.sock',
      }),
      execPlanFn: (plan) => {
        executed.push(plan.harness);
        const trialDir = path.join(plan.jobDir, 'trials', 'fix-ocaml-gc__0');
        mkdirSync(trialDir, { recursive: true });
        writeFileSync(
          path.join(trialDir, 'result.json'),
          JSON.stringify({
            task_name: 'fix-ocaml-gc',
            trial_index: 0,
            verifier_result: { rewards: { reward: 1 } },
            agent_result: { n_input_tokens: 1000, n_cache_tokens: 0, n_output_tokens: 100, cost_usd: 999.0 },
          }),
          'utf8',
        );
        return { exitCode: 0, stderr: '' };
      },
    });

    expect(executed).toEqual(['lilka-meta', 'aider']);
    expect(report.budget.maxUsdTotal).toBe(0);
    expect(report.budget.budgetExceeded).toBe(false);
    expect(report.executions.every((e) => e.status === 'completed')).toBe(true);
    const lilkaPlan = report.plans.find((p) => p.harness === 'lilka-meta')!;
    expect(lilkaPlan.command).toContain('timeout_sec=0');

    // Colima socket detection when DOCKER_HOST is unset and default Docker fails
    const colimaSock = '/Users/tester/.colima/default/docker.sock';
    const resolved = resolveDockerHostEnv(
      { HOME: '/Users/tester' },
      {
        homeDir: '/Users/tester',
        existsSyncImpl: (target) => target === colimaSock,
        probeDockerImpl: (probeEnv) =>
          probeEnv.DOCKER_HOST === `unix://${colimaSock}`
            ? { ok: true, version: '27.5.1', error: '' }
            : { ok: false, version: '', error: 'Cannot connect to /var/run/docker.sock' },
      },
    );
    expect(resolved.dockerAvailable).toBe(true);
    expect(resolved.dockerHost).toBe(`unix://${colimaSock}`);
    expect(resolved.dockerMessage).toContain('Colima');

    const childEnv = buildHarborChildEnv({ PATH: '/usr/bin' }, resolved.dockerHost, '/repo');
    expect(childEnv.DOCKER_HOST).toBe(`unix://${colimaSock}`);
    expect(childEnv.PYTHONPATH).toBe('/repo');
  });

  it('builds Linux arm64 CLI tarball command targeting Colima/Docker with native deps', () => {
    const options = parseBuildTarballArgs(['--arch', 'arm64', '--dry-run'], '/repo');
    const paths = resolveTarballOutputPaths(options);
    expect(paths.tarballPath).toBe(path.resolve('/repo', 'dist-lilka-cli-linux/lilka-cli-linux-arm64.tar.gz'));

    const script = buildContainerScript(options);
    expect(script).toContain('bun install --frozen-lockfile');
    expect(script).toContain('bun run build:cli-runtime');
    expect(script).toContain('lilka-cli-linux-arm64.tar.gz');
    expect(script).toContain('bootstrap --ephemeral');

    const dockerCmd = buildDockerRunCommand(options);
    expect(dockerCmd.slice(0, 5)).toEqual(['docker', 'run', '--rm', '--platform', 'linux/arm64']);
    expect(dockerCmd).toContain('ubuntu:22.04');
    expect(script).toContain('bun-v1.4.2');
    expect(script).toContain('node-gyp rebuild');

    const dryResult = buildLinuxCliTarball(options, {
      env: {},
      resolveDockerFn: () => ({
        dockerAvailable: true,
        dockerHost: 'unix:///Users/tester/.colima/default/docker.sock',
        dockerMessage: 'Docker daemon ready via Colima',
      }),
    });
    expect(dryResult.dryRun).toBe(true);
    expect(dryResult.dockerHost).toBe('unix:///Users/tester/.colima/default/docker.sock');
    expect(dryResult.tarballPath).toBe(paths.tarballPath);
  });
});
