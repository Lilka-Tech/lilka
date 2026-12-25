import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type BinaryProbeStatus, probeHarborPreflight, resolveGeminiApiKeyMeta, resolveParetoModelPricing, runPreflight } from './preflight';
import { DEFAULT_PARETO_HARNESSES } from './types';

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function makeFakeBinaryProbe(overrides: Partial<Record<string, Partial<BinaryProbeStatus>>> = {}) {
  return (name: string): BinaryProbeStatus => {
    const base: BinaryProbeStatus = {
      name,
      available: name !== 'goose',
      path: name !== 'goose' ? `/usr/local/bin/${name}` : null,
      version: name !== 'goose' ? `${name} 1.0.0` : null,
      daemonReady: name === 'docker' ? false : undefined,
      note: name === 'docker' ? 'Docker installed, daemon not running' : undefined,
    };
    return { ...base, ...overrides[name] };
  };
}

describe('Pareto preflight — API key resolution & secret safety', () => {
  it('loads GEMINI_API_KEY from .env.local without ever exposing the raw key in PreflightReport', async () => {
    const dir = makeTempDir('pareto-env-');
    const secret = 'AIzaSyFAKE_TEST_SECRET_VALUE_987654321';
    try {
      const envLocalPath = path.join(dir, '.env.local');
      writeFileSync(envLocalPath, `# comment\nGEMINI_API_KEY="${secret}"\n`, 'utf8');

      const keyMeta = resolveGeminiApiKeyMeta({}, envLocalPath);
      expect(keyMeta.source).toBe('env_local');
      expect(keyMeta.apiKey).toBe(secret);

      const mockFetch = (async (input: string | URL | Request): Promise<Response> => {
        const url = String(input);
        if (url.includes('/v1beta/models?')) {
          return new Response(
            JSON.stringify({
              models: [
                { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-3.1-pro-preview', supportedGenerationMethods: ['generateContent'] },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('gemini-3.5-flash-lite:generateContent')) {
          return new Response(`Model not found for key ${secret}`, { status: 404 });
        }
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;

      const report = await runPreflight({
        suite: 'hard-stateful',
        tiers: ['weak', 'workhorse', 'frontier'],
        harnesses: ['lilka-meta', 'claude-code', 'goose'],
        repeats: 1,
        budget: { maxUsdTotal: 50, maxUsdPerCell: 20, maxUsdPerTask: 2.5 },
        env: {},
        envLocalPath,
        fetchImpl: mockFetch,
        probeBinaryImpl: makeFakeBinaryProbe(),
      });

      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain(secret);
      expect(report.apiKeyPresent).toBe(true);
      expect(report.apiKeySource).toBe('env_local');
      // gemini-3.5-flash-lite wasn't in catalog -> dynamically resolved to live gemini-2.5-flash-lite!
      expect(report.tiers.weak.selectedModel).toBe('gemini-2.5-flash-lite');
      expect(report.tiers.weak.liveVerified).toBe(true);
      expect(report.tiers.weak.httpStatus).toBe(200);
      expect(report.tiers.workhorse.selectedModel).toBe('gemini-3-flash-preview');
      expect(report.tiers.workhorse.liveVerified).toBe(true);
      expect(report.tiers.frontier.selectedModel).toBe('gemini-3.1-pro-preview');
      expect(report.tiers.frontier.liveVerified).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Pareto preflight — Cost estimation, pricing fallback & environment readiness', () => {
  it('uses single lilka-meta + peer harnesses as default Pareto matrix harnesses', () => {
    expect(DEFAULT_PARETO_HARNESSES).toEqual(['lilka-meta', 'claude-code', 'goose', 'opencode', 'codex', 'gemini-cli']);
  });

  it('computes accurate worst-case & expected cost estimates and flags Harbor suite when Docker daemon is down', async () => {
    const report = await runPreflight({
      suite: 'harbor:terminal-bench-2.0-hard',
      tiers: ['weak', 'workhorse', 'frontier'],
      harnesses: ['lilka-meta', 'claude-code', 'goose'],
      repeats: 2,
      budget: { maxUsdTotal: 10, maxUsdPerCell: 5, maxUsdPerTask: 2.5 },
      skipLiveProbe: true,
      env: {},
      envLocalPath: '/nonexistent/.env.local',
      probeBinaryImpl: makeFakeBinaryProbe({ docker: { available: true, daemonReady: false } }),
    });

    // 3 tiers * 3 harnesses * 2 repeats = 18 cells
    expect(report.costEstimate.cellCount).toBe(18);
    expect(report.costEstimate.tasksPerCell).toBe(15);
    expect(report.costEstimate.totalExpectedUsd).toBeGreaterThan(0);
    expect(report.costEstimate.totalWorstCaseUsd).toBeGreaterThan(report.costEstimate.totalExpectedUsd);
    expect(report.costEstimate.exceedsMaxUsdTotal).toBe(true);
    expect(report.suiteReady).toBe(false);
    expect(report.suiteReadinessNote).toContain('Docker daemon unavailable');

    const gooseReadiness = report.harnesses.find((h) => h.harness === 'goose');
    expect(gooseReadiness?.ready).toBe(false);
    expect(gooseReadiness?.missingBinaries).toEqual(['goose']);

    const claudeReadiness = report.harnesses.find((h) => h.harness === 'claude-code');
    expect(claudeReadiness?.ready).toBe(true);
  });

  it('resolves fallback pricing for newly discovered Flash-Lite slugs not present in config.yaml', () => {
    const pricing = resolveParetoModelPricing('gemini-2.5-flash-lite', 'weak', {});
    expect(pricing.inputPer1m).toBe(0.1);
    expect(pricing.outputPer1m).toBe(0.4);

    const unknownTierPricing = resolveParetoModelPricing('gemini-future-ultra-pro', 'frontier', {});
    expect(unknownTierPricing.inputPer1m).toBe(2);
    expect(unknownTierPricing.outputPer1m).toBe(12);
  });

  it('auto-detects Colima docker socket in probeHarborPreflight when DOCKER_HOST is unset and default socket fails', () => {
    const colimaSock = '/Users/dev/.colima/default/docker.sock';
    const result = probeHarborPreflight({
      env: { HOME: '/Users/dev' },
      homeDir: '/Users/dev',
      whichImpl: (bin) => `/usr/local/bin/${bin}`,
      existsSyncImpl: (target) => target === colimaSock,
      runQuickCommandImpl: (_cmd, env) =>
        env?.DOCKER_HOST === `unix://${colimaSock}` ? { ok: true, output: '27.5.1' } : { ok: false, output: 'Cannot connect to Docker daemon' },
    });

    expect(result.harborAvailable).toBe(true);
    expect(result.dockerAvailable).toBe(true);
    expect(result.dockerDaemonReady).toBe(true);
    expect(result.dockerHost).toBe(`unix://${colimaSock}`);
    expect(result.note).toContain('Colima');
  });

  it('does not flag exceedsMaxUsdTotal when maxUsdTotal is 0 (uncapped)', async () => {
    const report = await runPreflight({
      suite: 'hard-stateful',
      tiers: ['frontier'],
      harnesses: ['lilka-meta'],
      repeats: 1,
      budget: { maxUsdTotal: 0, maxUsdPerCell: 0 },
      skipLiveProbe: true,
      env: {},
      envLocalPath: '/nonexistent/.env.local',
      probeBinaryImpl: makeFakeBinaryProbe({ docker: { available: true, daemonReady: true } }),
    });

    expect(report.costEstimate.exceedsMaxUsdTotal).toBe(false);
    expect(report.costEstimate.exceedsMaxUsdPerCell).toBe(false);
  });
});
