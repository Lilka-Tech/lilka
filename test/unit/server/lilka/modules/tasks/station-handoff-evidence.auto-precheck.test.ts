import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StepPreCheckConfigSchema } from '@/server/lilka/steps/domain/entities/step.entity';
import {
  DEFAULT_AUTO_PRECHECK_TIMEOUT_MS,
  detectAutoPreCheckCommands,
  executeStationPreCheck,
  PRECHECK_OUTPUT_MAX_BYTES,
} from '@/server/lilka/tasks/domain/services/station-handoff-evidence.helper';
import { STEP_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-step-tools.data';

const tempDirs: string[] = [];

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('StepPreCheckConfigSchema (auto mode)', () => {
  it('accepts mode: "auto" with optional timeoutMs and rejects empty or invalid mode configs', () => {
    expect(StepPreCheckConfigSchema.safeParse({ mode: 'auto' }).success).toBe(true);
    expect(StepPreCheckConfigSchema.safeParse({ mode: 'auto', timeoutMs: 30_000 }).success).toBe(true);
    expect(StepPreCheckConfigSchema.safeParse({ command: 'npm test' }).success).toBe(true);
    expect(StepPreCheckConfigSchema.safeParse({ toolName: 'check_lint' }).success).toBe(true);

    const emptyResult = StepPreCheckConfigSchema.safeParse({});
    expect(emptyResult.success).toBe(false);
    if (!emptyResult.success) {
      expect(emptyResult.error.issues[0]?.message).toBe('preCheck must define mode: "auto", command, or toolName.');
    }

    expect(StepPreCheckConfigSchema.safeParse({ mode: 'invalid' }).success).toBe(false);
    expect(StepPreCheckConfigSchema.safeParse({ command: '   ' }).success).toBe(false);
  });
});

describe('detectAutoPreCheckCommands', () => {
  it('detects Bun runner via bun.lock, bun.lockb, or packageManager and returns typecheck then test', async () => {
    const bunLockDir = await createTempDir('lilka-auto-bun-lock-');
    await writeFile(join(bunLockDir, 'bun.lock'), '', 'utf8');
    await writeFile(join(bunLockDir, 'package.json'), JSON.stringify({ scripts: { typecheck: 'tsc --noEmit', test: 'bun test' } }), 'utf8');
    expect(await detectAutoPreCheckCommands(bunLockDir)).toEqual(['bun run typecheck', 'bun run test']);

    const bunLockbDir = await createTempDir('lilka-auto-bun-lockb-');
    await writeFile(join(bunLockbDir, 'bun.lockb'), '', 'utf8');
    await writeFile(join(bunLockbDir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }), 'utf8');
    expect(await detectAutoPreCheckCommands(bunLockbDir)).toEqual(['bun run test']);

    const bunPmDir = await createTempDir('lilka-auto-bun-pm-');
    await writeFile(
      join(bunPmDir, 'package.json'),
      JSON.stringify({ packageManager: 'bun@1.4.2', scripts: { typecheck: 'tsc --noEmit', test: 'vitest run' } }),
      'utf8',
    );
    expect(await detectAutoPreCheckCommands(bunPmDir)).toEqual(['bun run typecheck', 'bun run test']);
  });

  it('detects npm project skipping default placeholder test script and falls back to local tsc', async () => {
    const npmDir = await createTempDir('lilka-auto-npm-');
    await writeFile(join(npmDir, 'package.json'), JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }), 'utf8');
    await writeFile(join(npmDir, 'tsconfig.json'), '{}', 'utf8');
    await mkdir(join(npmDir, 'node_modules', '.bin'), { recursive: true });
    await writeFile(join(npmDir, 'node_modules', '.bin', 'tsc'), '#!/bin/sh\n', 'utf8');

    expect(await detectAutoPreCheckCommands(npmDir)).toEqual(['./node_modules/.bin/tsc --noEmit']);

    const npmFullDir = await createTempDir('lilka-auto-npm-full-');
    await writeFile(join(npmFullDir, 'package.json'), JSON.stringify({ scripts: { typecheck: 'tsc --noEmit', test: 'node --test' } }), 'utf8');
    expect(await detectAutoPreCheckCommands(npmFullDir)).toEqual(['npm run typecheck', 'npm test']);
  });

  it('detects Python pytest only when marker exists and pytest binary is available', async () => {
    const pyDir = await createTempDir('lilka-auto-python-');
    await writeFile(join(pyDir, 'pyproject.toml'), '[project]\nname = "demo"\n', 'utf8');

    expect(await detectAutoPreCheckCommands(pyDir, { hasCommand: async (cmd) => cmd === 'pytest' })).toEqual(['pytest -q']);
    expect(await detectAutoPreCheckCommands(pyDir, { hasCommand: async () => false })).toEqual([]);

    const pytestIniDir = await createTempDir('lilka-auto-pytest-ini-');
    await writeFile(join(pytestIniDir, 'pytest.ini'), '[pytest]\n', 'utf8');
    expect(await detectAutoPreCheckCommands(pytestIniDir, { hasCommand: async (cmd) => cmd === 'pytest' })).toEqual(['pytest -q']);

    const setupCfgDir = await createTempDir('lilka-auto-setup-cfg-');
    await writeFile(join(setupCfgDir, 'setup.cfg'), '[metadata]\nname = demo\n', 'utf8');
    expect(await detectAutoPreCheckCommands(setupCfgDir, { hasCommand: async (cmd) => cmd === 'pytest' })).toEqual(['pytest -q']);
  });

  it('detects Rust (Cargo.toml) and Go (go.mod) test commands', async () => {
    const rustDir = await createTempDir('lilka-auto-rust-');
    await writeFile(join(rustDir, 'Cargo.toml'), '[package]\nname = "demo"\n', 'utf8');
    expect(await detectAutoPreCheckCommands(rustDir)).toEqual(['cargo test --no-fail-fast']);

    const goDir = await createTempDir('lilka-auto-go-');
    await writeFile(join(goDir, 'go.mod'), 'module example.com/demo\n', 'utf8');
    expect(await detectAutoPreCheckCommands(goDir)).toEqual(['go test ./...']);
  });

  it('uses Makefile test: target only as fallback when no higher-priority markers matched', async () => {
    const makeWithTestDir = await createTempDir('lilka-auto-make-test-');
    await writeFile(join(makeWithTestDir, 'Makefile'), '.PHONY: build test\nbuild:\n\techo build\ntest:\n\techo ok\n', 'utf8');
    expect(await detectAutoPreCheckCommands(makeWithTestDir)).toEqual(['make test']);

    const makeWithoutTestDir = await createTempDir('lilka-auto-make-no-test-');
    await writeFile(join(makeWithoutTestDir, 'Makefile'), '.PHONY: test\nbuild:\n\techo build\ntest-unit:\n\techo unit\n', 'utf8');
    expect(await detectAutoPreCheckCommands(makeWithoutTestDir)).toEqual([]);

    const rustAndMakeDir = await createTempDir('lilka-auto-rust-make-');
    await writeFile(join(rustAndMakeDir, 'Cargo.toml'), '[package]\nname = "demo"\n', 'utf8');
    await writeFile(join(rustAndMakeDir, 'Makefile'), 'test:\n\techo make\n', 'utf8');
    expect(await detectAutoPreCheckCommands(rustAndMakeDir)).toEqual(['cargo test --no-fail-fast']);
  });

  it('returns empty array for empty dirs or malformed package.json and caps total commands at 2', async () => {
    const emptyDir = await createTempDir('lilka-auto-empty-');
    expect(await detectAutoPreCheckCommands(emptyDir)).toEqual([]);
    expect(await detectAutoPreCheckCommands('')).toEqual([]);

    const brokenPkgDir = await createTempDir('lilka-auto-broken-pkg-');
    await writeFile(join(brokenPkgDir, 'package.json'), '{ invalid json', 'utf8');
    expect(await detectAutoPreCheckCommands(brokenPkgDir)).toEqual([]);

    const polyglotDir = await createTempDir('lilka-auto-polyglot-');
    await writeFile(join(polyglotDir, 'package.json'), JSON.stringify({ scripts: { typecheck: 'tsc --noEmit' } }), 'utf8');
    await writeFile(join(polyglotDir, 'pyproject.toml'), '[project]\nname = "demo"\n', 'utf8');
    await writeFile(join(polyglotDir, 'Cargo.toml'), '[package]\nname = "demo"\n', 'utf8');
    await writeFile(join(polyglotDir, 'go.mod'), 'module example.com/demo\n', 'utf8');
    expect(await detectAutoPreCheckCommands(polyglotDir, { hasCommand: async (cmd) => cmd === 'pytest' })).toEqual(['npm run typecheck', 'pytest -q']);
  });
});

describe('executeStationPreCheck (mode: "auto")', () => {
  it('runs detected commands sequentially, reports exit codes with Mode: auto, and returns null in empty dirs', async () => {
    expect(DEFAULT_AUTO_PRECHECK_TIMEOUT_MS).toBe(90_000);

    const emptyDir = await createTempDir('lilka-exec-auto-empty-');
    expect(await executeStationPreCheck({ preCheck: { mode: 'auto' }, workspaceRoot: emptyDir })).toBeNull();
    expect(await executeStationPreCheck({ preCheck: { mode: 'auto' }, workspaceRoot: '' })).toBeNull();

    const dir = await createTempDir('lilka-exec-auto-bun-');
    await writeFile(join(dir, 'bun.lock'), '', 'utf8');
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({
        name: 'auto-precheck-fixture',
        scripts: {
          typecheck: 'echo "TYPECHECK_OK_MARKER"',
          test: 'echo "TEST_FAIL_MARKER" && exit 1',
        },
      }),
      'utf8',
    );

    const evidence = await executeStationPreCheck({
      preCheck: { mode: 'auto' },
      workspaceRoot: dir,
    });

    expect(evidence).not.toBeNull();
    expect(evidence!).toContain('<station_precheck_evidence>');
    expect(evidence!).toContain('Mode: auto');
    expect(evidence!).toContain('Command: bun run typecheck');
    expect(evidence!).toContain('Exit code: 0');
    expect(evidence!).toContain('TYPECHECK_OK_MARKER');
    expect(evidence!).toContain('Command: bun run test');
    expect(evidence!).toContain('Exit code: 1');
    expect(evidence!).toContain('TEST_FAIL_MARKER');
    expect(evidence!).toContain('Timed out: false');
    expect(evidence!).toContain('</station_precheck_evidence>');
  });

  it('bounds combined auto preCheck output within PRECHECK_OUTPUT_MAX_BYTES and stops early on timeout', async () => {
    const noisyDir = await createTempDir('lilka-exec-auto-noisy-');
    await writeFile(join(noisyDir, 'bun.lock'), '', 'utf8');
    await writeFile(
      join(noisyDir, 'package.json'),
      JSON.stringify({
        name: 'auto-precheck-noisy',
        scripts: {
          typecheck: 'printf "TC_HEAD\\n" && printf "a%.0s" $(seq 1 18000) && printf "\\nTC_TAIL\\n"',
          test: 'printf "TEST_HEAD\\n" && printf "b%.0s" $(seq 1 18000) && printf "\\nTEST_TAIL\\n"',
        },
      }),
      'utf8',
    );

    const noisyEvidence = await executeStationPreCheck({
      preCheck: { mode: 'auto' },
      workspaceRoot: noisyDir,
    });
    expect(noisyEvidence).not.toBeNull();
    expect(noisyEvidence!).toContain('Mode: auto');
    expect(noisyEvidence!).toContain('TC_HEAD');
    expect(noisyEvidence!).toContain('TC_TAIL');
    expect(noisyEvidence!).toContain('TEST_HEAD');
    expect(noisyEvidence!).toContain('TEST_TAIL');
    expect(noisyEvidence!).toContain('[truncated ');
    expect(Buffer.byteLength(noisyEvidence!, 'utf8')).toBeLessThan(PRECHECK_OUTPUT_MAX_BYTES + 128);

    const timeoutDir = await createTempDir('lilka-exec-auto-timeout-');
    await writeFile(join(timeoutDir, 'bun.lock'), '', 'utf8');
    await writeFile(
      join(timeoutDir, 'package.json'),
      JSON.stringify({
        name: 'auto-precheck-timeout',
        scripts: {
          typecheck: 'sleep 5',
          test: 'echo "SHOULD_NOT_RUN"',
        },
      }),
      'utf8',
    );

    const timeoutEvidence = await executeStationPreCheck({
      preCheck: { mode: 'auto', timeoutMs: 1_000 },
      workspaceRoot: timeoutDir,
    });
    expect(timeoutEvidence).not.toBeNull();
    expect(timeoutEvidence!).toContain('Command: bun run typecheck');
    expect(timeoutEvidence!).toContain('Exit code: timeout');
    expect(timeoutEvidence!).toContain('Timed out: true');
    expect(timeoutEvidence!).not.toContain('SHOULD_NOT_RUN');
    expect(timeoutEvidence!).not.toContain('Command: bun run test');
  });

  it('keeps explicit command and toolName priority over mode: "auto" and respects pre-aborted signals', async () => {
    const dir = await createTempDir('lilka-exec-auto-priority-');
    await writeFile(join(dir, 'bun.lock'), '', 'utf8');
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'echo "AUTO_SCRIPT_SHOULD_NOT_RUN"' } }), 'utf8');

    const commandEvidence = await executeStationPreCheck({
      preCheck: { mode: 'auto', command: 'echo "EXPLICIT_COMMAND_WINS"' },
      workspaceRoot: dir,
    });
    expect(commandEvidence).not.toBeNull();
    expect(commandEvidence!).toContain('EXPLICIT_COMMAND_WINS');
    expect(commandEvidence!).not.toContain('AUTO_SCRIPT_SHOULD_NOT_RUN');
    expect(commandEvidence!).not.toContain('Mode: auto');

    const toolEvidence = await executeStationPreCheck({
      preCheck: { mode: 'auto', toolName: 'check_lint', args: { strict: true } },
      workspaceRoot: dir,
      toolRunner: async (name, args) => ({ tool: name, strict: args.strict }),
    });
    expect(toolEvidence).not.toBeNull();
    expect(toolEvidence!).toContain('Tool: check_lint');
    expect(toolEvidence!).not.toContain('Mode: auto');

    const controller = new AbortController();
    controller.abort();
    const abortedEvidence = await executeStationPreCheck({
      preCheck: { mode: 'auto' },
      workspaceRoot: dir,
      abortSignal: controller.signal,
    });
    expect(abortedEvidence).toBeNull();
  });

  it('exposes preCheck.mode: "auto" in create_station and update_station schemas without legacy agency wording', () => {
    for (const slug of ['create_station', 'update_station']) {
      const spec = STEP_TOOL_SPECS.find((item) => item.slug === slug);
      expect(spec).toBeDefined();
      const params = spec!.parameters as {
        properties: {
          stationConfig: {
            description: string;
            properties: {
              preCheck: {
                properties: {
                  mode: { type: string; enum: string[]; description: string };
                };
              };
            };
          };
        };
      };
      const stationConfig = params.properties.stationConfig;
      expect(stationConfig.description).toContain('mode?: "auto"');
      expect(stationConfig.properties.preCheck.properties.mode.enum).toEqual(['auto']);
      expect(JSON.stringify(stationConfig)).not.toMatch(/\b(agenc(?:y|ies)|ag[êe]ncias?)\b/i);
    }
  });
});
