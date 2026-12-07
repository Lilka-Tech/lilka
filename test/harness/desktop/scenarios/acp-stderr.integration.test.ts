import { describe, expect, it } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { AcpUserPromptCoordinator } from '../../../../src/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '../../../../src/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpProcessManager } from '../../../../src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '../../../../src/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { FileValidationService } from '../../../../src/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

async function drain<T>(stream: AsyncGenerator<any, T, unknown>) {
  let next = await stream.next();
  while (!next.done) next = await stream.next();
  return next.value;
}

describe('P02 real ACP stdio diagnostic integration (no OS terminal capability claims)', () => {
  it('bounds 1 MiB stderr and logs only incremental metadata across two noisy turns and a quiet turn', async () => {
    if (!process.env.LILKA_HARNESS_RUN_ID) throw new Error('PRIVATE_H01_RUN_REQUIRED');
    const logger = createPinoLoggerMock();
    const adapter = new AcpStreamAdapter(
      new AcpProcessManager(logger as any),
      new FileValidationService(logger as any),
      {
        getSchema: () => null,
        execute: async () => ({}),
        listAll: () => [],
        has: () => false,
      } as any,
      { get: () => undefined, getAll: () => ({}), values: () => [] } as any,
      { assertExecutableAllowed: () => undefined } as any,
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger as any,
    );
    const agent: any = {
      id: 'fixture-stderr-agent',
      type: 'acp',
      name: 'Fixture diagnostics',
      description: 'Local subprocess fixture',
      systemPrompt: null,
      acpCommand: process.execPath,
      acpArgs: JSON.stringify([fileURLToPath(new URL('../../../shared/acp-stderr-regression-agent.mjs', import.meta.url))]),
      acpEnv: null,
      skillUseMode: 'discovery',
      injectSkillMarkdown: false,
      toolCallPermissions: [],
    };
    const connection = await adapter.openConnection({ agent });
    const observed: Array<{
      retainedBytes: number;
      discardedBytes: number;
      totalBytes: number;
    }> = [];
    const takeDiagnostics = connection.takeStderrDiagnostics!.bind(connection);
    connection.takeStderrDiagnostics = () => {
      const snapshot = takeDiagnostics();
      if (snapshot)
        observed.push({
          retainedBytes: snapshot.retainedBytes,
          discardedBytes: snapshot.discardedBytes,
          totalBytes: snapshot.totalBytes,
        });
      return snapshot;
    };
    const waitForTail = async (suffix: string) => {
      const deadline = performance.now() + 5000;
      while (!connection.stderrOutput.endsWith(suffix)) {
        if (performance.now() > deadline) throw new Error('STDERR_FIXTURE_BARRIER_TIMEOUT');
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    };
    const warnings = () =>
      logger.warn.mock.calls.map((call: unknown[]) => String(call[0])).filter((message) => message.includes('ACP emitted diagnostic stderr'));
    try {
      await waitForTail('sk-abc');
      expect(Buffer.byteLength(connection.stderrOutput)).toBeLessThanOrEqual(65536);
      expect(
        (
          await drain(
            adapter.generateStream({
              agent,
              history: [],
              userPrompt: 'first',
              connection,
              keepAlive: true,
            }),
          )
        ).text,
      ).toBe('first completed');
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain('totalBytes=1048576');
      const second = adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'second',
        connection,
        keepAlive: true,
      });
      expect((await second.next()).done).toBe(false);
      await waitForTail('defghijklmnop');
      connection.writeNotification('fixture/continue', {});
      expect((await drain(second)).text).toBe('second completed');
      expect(warnings()).toHaveLength(2);
      expect(warnings()[1]).toContain(`newRetainedBytes=${Buffer.byteLength('defghijklmnop')}`);
      expect(warnings().join('')).not.toContain('sk-abc');
      expect(warnings().join('')).not.toContain('defghijklmnop');
      expect(warnings().join('')).not.toContain('π🙂');
      expect(Buffer.byteLength(connection.stderrOutput)).toBeLessThanOrEqual(65536);
      expect(
        (
          await drain(
            adapter.generateStream({
              agent,
              history: [],
              userPrompt: 'third',
              connection,
              keepAlive: true,
            }),
          )
        ).text,
      ).toBe('quiet completed');
      expect(warnings()).toHaveLength(2);
      expect(connection.takeStderrDiagnostics?.()).toBeNull();
      expect(observed).toEqual([
        {
          retainedBytes: 65536,
          discardedBytes: 1048576 - 65536,
          totalBytes: 1048576,
        },
        {
          retainedBytes: Buffer.byteLength('defghijklmnop'),
          discardedBytes: 0,
          totalBytes: 1048576 + Buffer.byteLength('defghijklmnop'),
        },
      ]);
      console.log(
        JSON.stringify({
          phase: 'P02-real-stdio',
          receivedInitialBytes: 1048576,
          maxRetainedBytes: 65536,
          drains: observed,
          quietTurnNewWarnings: 0,
          rawDiagnosticsInWarn: false,
        }),
      );
    } finally {
      await adapter.closeConnection(connection);
    }
  });
});

it('continuous Unicode stderr stays bounded on real stdio and quiet turn does not replay logs', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
  const { createAcpFixtureEndpoint } = await import('../fixtures/acp/launch.mjs');
  const { makeAcpLocalScenario } = await import('./acp-local-closure.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = await mkdtemp(join(tmpdir(), 'continuous-stderr-'));
  const fixture = await createAcpFixtureEndpoint({
    directory,
    ownershipMode: 'external-supervisor',
    scenario: makeAcpLocalScenario('stderr'),
  });
  const logger = createPinoLoggerMock() as any;
  const adapter = new AcpStreamAdapter(
    new AcpProcessManager(logger),
    new FileValidationService(logger),
    {
      getSchema: () => null,
      execute: async () => ({}),
      listAll: () => [],
      has: () => false,
    } as any,
    { get: () => undefined, getAll: () => ({}), values: () => [] } as any,
    { assertExecutableAllowed: () => undefined } as any,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    logger,
  );
  const agent: any = {
    id: 'continuous',
    type: 'acp',
    name: 'Continuous',
    systemPrompt: null,
    acpCommand: fixture.command,
    acpArgs: JSON.stringify(fixture.args),
    acpEnv: null,
    injectSkillMarkdown: false,
    toolCallPermissions: [],
  };
  const connection = await adapter.openConnection({ agent });
  const samples: { retained: number; total: number }[] = [];
  let lastTotal = 0;
  try {
    for (let frames = 64; frames <= 1024; frames += 64) {
      await fixture.waitForEvent((e: any) => e.type === 'stderr-stream-progress' && e.completedFrames === frames, 30000);
      const diagnostic = connection.takeStderrDiagnostics?.();
      expect(Buffer.byteLength(connection.stderrOutput)).toBeLessThanOrEqual(65536);
      expect(connection.stderrOutput).not.toContain('\uFFFD');
      if (diagnostic) {
        expect(diagnostic.totalBytes).toBeGreaterThanOrEqual(lastTotal);
        lastTotal = diagnostic.totalBytes;
      }
      samples.push({
        retained: Buffer.byteLength(connection.stderrOutput),
        total: lastTotal,
      });
    }
    const completed = await fixture.waitForEvent((e: any) => e.type === 'stderr-stream-complete', 30000);
    const deadline = performance.now() + 5000;
    while (!connection.stderrOutput.endsWith('STDERR_STREAM_COMPLETE_1024:π🙂\n')) {
      if (performance.now() > deadline) throw Error('STDERR_TAIL_TIMEOUT');
      await new Promise((r) => setTimeout(r, 10));
    }
    const final = connection.takeStderrDiagnostics?.();
    expect(final?.totalBytes ?? lastTotal).toBe(completed.totalBytes);
    expect(completed.totalBytes).toBe(1024 * 4096 + Buffer.byteLength('\nSTDERR_STREAM_COMPLETE_1024:π🙂\n'));
    expect(samples.at(-1)!.retained).toBeGreaterThan(65000);
    expect(samples.at(-2)!.retained).toBeGreaterThan(65000);
    const warnings = () => logger.warn.mock.calls.filter((call: any[]) => String(call[0]).includes('ACP emitted diagnostic stderr'));
    const before = warnings().length;
    for (const [userPrompt, text] of [
      ['LOCAL_STDERR_ONE', 'NOISY_ONE'],
      ['LOCAL_STDERR_TWO', 'NOISY_TWO'],
      ['LOCAL_STDERR_QUIET', 'QUIET_THREE'],
    ])
      expect(
        (
          await drain(
            adapter.generateStream({
              agent,
              history: [],
              userPrompt,
              connection,
              keepAlive: true,
            }),
          )
        ).text,
      ).toBe(text);
    expect(warnings().length).toBe(before);
    expect(connection.takeStderrDiagnostics?.()).toBeNull();
    fixture.assertScriptComplete();
    expect(fixture.owned.size).toBe(1);
  } finally {
    await adapter.closeConnection(connection);
    await fixture.stop();
    await rm(directory, { recursive: true, force: true });
  }
}, 45000);
it('actual ACP adapter retries only transient setup and stops on authentication error', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
  const { createAcpFixtureEndpoint } = await import('../fixtures/acp/launch.mjs');
  const { makeAcpLocalScenario } = await import('./acp-local-closure.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  for (const kind of ['initialize-retry', 'auth-terminal']) {
    const directory = await mkdtemp(join(tmpdir(), `real-${kind}-`)),
      fixture = await createAcpFixtureEndpoint({
        directory,
        ownershipMode: 'external-supervisor',
        scenario: makeAcpLocalScenario(kind),
      }),
      logger = createPinoLoggerMock() as any;
    const adapter = new AcpStreamAdapter(
      new AcpProcessManager(logger),
      new FileValidationService(logger),
      {
        getSchema: () => null,
        execute: async () => ({}),
        listAll: () => [],
        has: () => false,
      } as any,
      { get: () => undefined, getAll: () => ({}), values: () => [] } as any,
      { assertExecutableAllowed: () => undefined } as any,
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger,
    );
    const agent: any = {
      id: `real-${kind}`,
      type: 'acp',
      name: 'Lifecycle',
      systemPrompt: null,
      acpCommand: fixture.command,
      acpArgs: JSON.stringify(fixture.args),
      acpEnv: null,
      injectSkillMarkdown: false,
      toolCallPermissions: [],
    };
    let connection;
    try {
      if (kind === 'auth-terminal') {
        await expect(adapter.openConnection({ agent })).rejects.toThrow('authentication denied fixture');
        expect(fixture.lifecycleSequence.map((e: any) => e.method)).toEqual(['initialize', 'authenticate']);
        expect(fixture.acceptedSequence).toHaveLength(0);
      } else {
        connection = await adapter.openConnection({ agent });
        expect(fixture.lifecycleSequence.map((e: any) => e.method)).toEqual(['initialize', 'initialize', 'initialize', 'session/new']);
        expect(
          (
            await drain(
              adapter.generateStream({
                agent,
                history: [],
                userPrompt: 'LOCAL_RETRY',
                connection,
                keepAlive: true,
              }),
            )
          ).text,
        ).toBe('RETRY_COMPLETE_ONCE');
        fixture.assertScriptComplete();
      }
      fixture.assertLifecycleComplete();
    } finally {
      if (connection) await adapter.closeConnection(connection);
      await fixture.stop();
      await rm(directory, { recursive: true, force: true });
    }
  }
}, 20000);
