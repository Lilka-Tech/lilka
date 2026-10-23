import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import {
  assertInventoriedLocalDefaults,
  BLOCKED_LOCAL_SERVICE_PORTS,
  DEFAULT_ENDPOINT_SOURCES,
  verifyBootstrapLocalServices,
} from '../../runner/local-endpoints.mjs';
import {
  appLaunchArguments,
  assertLoopbackOrigin,
  evaluatePairedMetric,
  evaluatePerformanceGate,
  hashFile,
  packagedPaths,
  runPackagedScenario,
  secondsFromPs,
  sourceFingerprint,
  verifyBuild,
} from '../../runner/packaged-runner.mjs';
import { assertConversationOracle, assertFileDatabaseOracle } from '../../scenarios/quality-smoke.mjs';

describe('Packaged harness gates', () => {
  test('new local defaults or missing OS port proof block bootstrap instead of reaching a real provider', async () => {
    expect(() => assertInventoriedLocalDefaults([{ source: 'new-provider.ts', text: "baseUrl: 'http://localhost:8123/v1'" }])).toThrow('Unreviewed');
    const endpoints = assertInventoriedLocalDefaults([{ source: 'local.ts', text: "baseUrl: 'http://localhost:11434/v1'" }]);
    expect(endpoints[0].port).toBe(11434);
    await expect(verifyBootstrapLocalServices({ workspaceRoot: process.cwd(), isolation: {} })).rejects.toThrow('proof missing');
  });
  test('outer-Seatbelt-only is explicit, macOS-only and impossible without this run’s full proof', () => {
    const proof = {
      loopback: true,
      externalDenied: true,
      outsideWriteDenied: true,
      envReadDenied: true,
      enforcement: 'macOS sandbox-exec inherited process policy',
      runId: 'exclusive',
    };
    expect(() => appLaunchArguments({ isolation: proof, runId: 'exclusive', platform: 'darwin' })).toThrow('forbidden-sandbox-reinit');
    expect(appLaunchArguments({ isolation: { enforcement: 'compatible-isolation' }, platform: 'darwin' })).toEqual([]);
    expect(appLaunchArguments({ outerSeatbeltOnly: true, isolation: proof, runId: 'exclusive', platform: 'darwin' })).toEqual(['--no-sandbox']);
    for (const key of ['loopback', 'externalDenied', 'outsideWriteDenied', 'envReadDenied'])
      expect(() => appLaunchArguments({ outerSeatbeltOnly: true, isolation: { ...proof, [key]: false }, runId: 'exclusive', platform: 'darwin' })).toThrow();
    expect(() => appLaunchArguments({ outerSeatbeltOnly: true, isolation: proof, runId: 'wrong', platform: 'darwin' })).toThrow();
    expect(() => appLaunchArguments({ outerSeatbeltOnly: true, isolation: proof, runId: 'exclusive', platform: 'linux' })).toThrow();
  });
  test('rejects public endpoints, credentials and non-origin URLs', () => {
    for (const value of ['https://example.com', 'http://user:secret@127.0.0.1', 'http://127.0.0.1/api', 'file:///tmp/a'])
      expect(() => assertLoopbackOrigin(value)).toThrow();
    expect(assertLoopbackOrigin('http://127.0.0.1:1234')).toBe('http://127.0.0.1:1234');
  });

  test('build receipt detects dirty source and sidecar divergence, not just the asar', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'packaged-build-contract-'));
    try {
      execFileSync('git', ['init', '--quiet', root]);
      await mkdir(path.join(root, 'src'));
      await writeFile(path.join(root, 'src', 'fixture.ts'), 'export const value = 1;');
      const appPath = path.join(root, 'fixture.app');
      const files = packagedPaths(appPath, 'darwin');
      for (const file of Object.values(files)) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, 'fixture build');
      }
      const proof = { sourceFingerprint: await sourceFingerprint(root), appSha256: await hashFile(files.asar), serverSha256: await hashFile(files.server) };
      await verifyBuild({ appPath, buildProof: proof, workspaceRoot: root, platform: 'darwin' });
      await writeFile(files.server, 'different sidecar');
      await expect(verifyBuild({ appPath, buildProof: proof, workspaceRoot: root, platform: 'darwin' })).rejects.toThrow('serverSha256');
      await writeFile(files.server, 'fixture build');
      await writeFile(path.join(root, 'src', 'fixture.ts'), 'export const value = 2;');
      await expect(verifyBuild({ appPath, buildProof: proof, workspaceRoot: root, platform: 'darwin' })).rejects.toThrow('sourceFingerprint');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('missing build proof prevents launch and still invokes cleanup with a setup failure report', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'packaged-preflight-contract-'));
    let launches = 0;
    let closes = 0;
    try {
      const report = await runPackagedScenario({
        appPath: path.join(root, 'missing.app'),
        environment: { root, runId: 'contract', paths: { artifacts: path.join(root, 'artifacts') } },
        supervisor: {
          spawn: async () => {
            launches++;
          },
          proveIsolation: async () => ({ status: 'verified' }),
          close: async () => {
            closes++;
            return { status: 'clean' };
          },
        },
        scenario: async () => ({ status: 'passed' }),
        platformOrigin: 'http://127.0.0.1:1',
      });
      expect(report.status).toBe('setup-failed');
      expect(launches).toBe(0);
      expect(closes).toBe(1);
      expect(report.performance.status).toBe('inconclusive');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('a signaled app exit fails before any CDP attachment instead of waiting for the scenario deadline', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'packaged-signal-contract-'));
    let connects = 0;
    let closed = false;
    try {
      execFileSync('git', ['init', '--quiet', root]);
      for (const source of DEFAULT_ENDPOINT_SOURCES) {
        await mkdir(path.dirname(path.join(root, source)), { recursive: true });
        await writeFile(path.join(root, source), '// synthetic executable fixture without real local endpoints');
      }
      const appPath = path.join(root, 'fixture.app');
      const files = packagedPaths(appPath);
      for (const file of Object.values(files)) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, 'fixture');
      }
      const buildProof = {
        sourceFingerprint: await sourceFingerprint(root),
        appSha256: await hashFile(files.asar),
        serverSha256: await hashFile(files.server),
      };
      const report = await runPackagedScenario({
        appPath,
        buildProof,
        workspaceRoot: root,
        timeoutMs: 10000,
        platformOrigin: 'http://127.0.0.1:1',
        environment: { root, runId: 'signal-contract', paths: { artifacts: path.join(root, 'artifacts') } },
        supervisor: {
          proveIsolation: async () => ({
            loopback: true,
            externalDenied: true,
            outsideWriteDenied: true,
            envReadDenied: true,
            enforcement: 'contract-fixture',
            localServicePortsDenied: [...BLOCKED_LOCAL_SERVICE_PORTS],
          }),
          spawn: async () => ({ exitCode: null, signalCode: 'SIGTRAP', stdout: new PassThrough(), stderr: new PassThrough() }),
          snapshot: () => [],
          close: async () => {
            closed = true;
          },
        },
        scenario: async () => ({ status: 'passed' }),
        connectBrowser: async () => {
          connects++;
          throw new Error('must not attach');
        },
      });
      expect(report.status).toBe('failed');
      expect(report.error.message).toContain('SIGTRAP');
      expect(connects).toBe(0);
      expect(closed).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('single-run or unavailable metrics never produce statistical pass', () => {
    expect(evaluatePerformanceGate({ baseline: { cpu: 1 }, candidate: { cpu: 0 }, compatible: true, requiredMetrics: ['cpu'] }).status).toBe('inconclusive');
    expect(evaluatePerformanceGate({ baseline: { cpu: 1 }, candidate: {}, compatible: true, requiredMetrics: ['cpu'] }).status).toBe('inconclusive');
    expect(secondsFromPs('01:02.50')).toBe(62.5);
    expect(secondsFromPs('1-02:03:04')).toBe(93784);
    expect(() => secondsFromPs('unavailable')).toThrow();
  });

  test('repeated-run gate rejects regressions, preserves uncertainty and requires frozen budgets', () => {
    const baseline = Array(12).fill(100);
    const budget = { relativeTolerance: 0.1, absoluteTolerance: 0 };
    expect(evaluatePairedMetric({ baseline, candidate: Array(12).fill(105), ...budget }).status).toBe('passed');
    expect(evaluatePairedMetric({ baseline, candidate: Array(12).fill(130), ...budget }).status).toBe('failed');
    expect(evaluatePairedMetric({ baseline, candidate: [80, 80, 80, 80, 80, 80, 140, 140, 140, 140, 140, 140], ...budget }).status).toBe('inconclusive');
    expect(evaluatePairedMetric({ baseline, candidate: Array(12).fill(90) }).status).toBe('inconclusive');
    expect(
      evaluatePerformanceGate({
        compatible: true,
        baseline: { metrics: { latency: baseline } },
        candidate: { metrics: { latency: Array(12).fill(130) } },
        requiredMetrics: ['latency'],
        budgets: { latency: budget },
      }).status,
    ).toBe('failed');
  });
});

describe('Independent durable quality oracle', () => {
  const turns = [
    { prompt: 'one', expected: 'ONE' },
    { prompt: 'two', expected: 'TWO' },
  ];
  const messages = turns.flatMap((turn, index) => [
    { role: 'user', content: JSON.stringify([{ type: 'text', text: turn.prompt }]) },
    { role: 'assistant', content: JSON.stringify([{ type: 'text', text: turn.expected }]), lifecycleStatus: 'completed', generationRunId: `run-${index}` },
  ]);

  test('does not accept lost/duplicated/wrong-order or provisional assistant data', () => {
    expect(assertConversationOracle(messages, turns).completed).toBe(true);
    expect(() => assertConversationOracle(messages.slice(0, 3), turns)).toThrow();
    expect(() => assertConversationOracle([...messages, messages[3]], turns)).toThrow();
    expect(() => assertConversationOracle([messages[2], messages[3], messages[0], messages[1]], turns)).toThrow();
    expect(() => assertConversationOracle([messages[0], messages[2], messages[1], messages[3]], turns)).toThrow();
    expect(() =>
      assertConversationOracle(
        messages.map((message, index) => (index === 3 ? { ...message, lifecycleStatus: 'generating' } : message)),
        turns,
      ),
    ).toThrow();
  });

  test('reads a SQLite file independently and rejects a completed-looking duplicate', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'packaged-oracle-contract-'));
    const file = path.join(root, 'fixture.db');
    const db = new Database(file);
    try {
      db.exec('CREATE TABLE message_entity(role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT,conversationId TEXT)');
      const insert = db.query('INSERT INTO message_entity VALUES(?,?,?,?,?)');
      for (const message of messages)
        insert.run(message.role, message.content, message.lifecycleStatus ?? null, message.generationRunId ?? null, 'conversation');
      const result = await assertFileDatabaseOracle(file, [{ conversationId: 'conversation', turns }]);
      expect(result[0].assistants).toBe(2);
      insert.run('assistant', '"TWO"', 'completed', 'duplicate', 'conversation');
      await expect(assertFileDatabaseOracle(file, [{ conversationId: 'conversation', turns }])).rejects.toThrow();
    } finally {
      db.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
