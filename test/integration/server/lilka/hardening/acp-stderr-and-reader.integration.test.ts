import { describe, expect, it, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { AcpStdoutCapacityError, acpRawReaderBudget, createBoundedAcpReader } from '@/server/lilka/messages/domain/services/acp-bounded-reader';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpDiagnosticBuffer } from '@/server/lilka/messages/outbound/adapters/acp-diagnostic-buffer';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { findLocalResourceError } from '@/server/shared/helpers/local-resource-error';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createAcpFixtureEndpoint } from '../../../../fixtures/acp/launch.mjs';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

async function drain<T>(stream: AsyncGenerator<any, T, unknown>) {
  let next = await stream.next();
  while (!next.done) next = await stream.next();
  return next.value;
}

const turn = (text: string, steps: unknown[]) => ({ expectedUserMessage: text, steps });

function makeAcpLocalScenario(kind: 'initialize-retry' | 'auth-terminal') {
  const base = { version: 1, id: `local-${kind}`, watchdogMs: 60000, turnSelection: 'prompt-matched' };
  if (kind === 'initialize-retry')
    return {
      ...base,
      lifecycle: [
        { method: 'initialize', error: { code: -32603, message: 'initialize internal error fixture' } },
        { method: 'initialize', error: { code: -32603, message: 'initialize internal error fixture' } },
        { method: 'initialize' },
        { method: 'session/new' },
      ],
      turns: [turn('LOCAL_RETRY', [{ type: 'text', text: 'RETRY_COMPLETE_ONCE' }])],
    };
  return {
    ...base,
    auth: { methodId: 'fixture_login' },
    lifecycle: [{ method: 'initialize' }, { method: 'authenticate', error: { code: -32001, message: 'authentication denied fixture' } }],
    turns: [turn('UNEXPECTED_AUTH_PROMPT', [])],
  };
}

function makeAdapter(logger: any) {
  return new AcpStreamAdapter(
    new AcpProcessManager(logger),
    new FileValidationService(logger),
    { getSchema: () => null, execute: async () => ({}), listAll: () => [], has: () => false } as any,
    { get: () => undefined, getAll: () => ({}), values: () => [] } as any,
    { assertExecutableAllowed: () => undefined } as any,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    logger,
  );
}

describe('ACP diagnostic ring buffer invariants', () => {
  test('bounded tail retains latest lines after continuous stderr with no newline', () => {
    const b = new AcpDiagnosticBuffer(1024);
    for (let i = 0; i < 2000; i++) b.append('x'.repeat(2048));
    b.append('\nlast line 🙂\n');
    const snapshot = b.snapshot();
    expect(snapshot.retainedBytes).toBe(1024);
    expect(snapshot.totalBytes).toBe(4096000 + Buffer.byteLength('\nlast line 🙂\n'));
    expect(snapshot.discardedBytes).toBe(snapshot.totalBytes - 1024);
    expect(snapshot.text.endsWith('last line 🙂\n')).toBe(true);
  });

  test('second turn logs only new diagnostics and reports dropped unread bytes', () => {
    const b = new AcpDiagnosticBuffer(64);
    b.append('first turn\n');
    expect(b.drain()?.text).toBe('first turn\n');
    expect(b.drain()).toBeNull();
    b.append('second turn\n');
    expect(b.drain()?.text).toBe('second turn\n');
    b.append('z'.repeat(1000));
    expect(b.drain()?.discardedBytes).toBe(936);
    expect(b.drain()).toBeNull();
  });

  test('tail does not retain oversized source buffers and invalid limits fail', () => {
    const source = Buffer.alloc(1024 * 1024, 65);
    const b = new AcpDiagnosticBuffer(16);
    b.append(source);
    source.fill(66);
    expect(b.snapshot().text).toBe('A'.repeat(16));
    for (const cap of [0, 3, Number.NaN, Number.POSITIVE_INFINITY, 1.1]) expect(() => new AcpDiagnosticBuffer(cap)).toThrow();
  });

  test('ring wrap preserves byte order for many differently sized writes', () => {
    const buffer = new AcpDiagnosticBuffer(127);
    let all = '';
    for (let index = 0; index < 1000; index++) {
      const chunk = `${index}:` + String.fromCharCode(65 + (index % 26)).repeat(index % 149);
      all += chunk;
      buffer.append(chunk);
      expect(buffer.snapshot().text).toBe(all.slice(-127));
      expect(buffer.snapshot().retainedBytes).toBe(Math.min(all.length, 127));
    }
  });

  test('multibyte UTF-8 wrap skips leading continuation bytes and trailing partial sequences without U+FFFD corruption', () => {
    const buffer = new AcpDiagnosticBuffer(16);
    const emoji = '🙂'; // 4-byte UTF-8 sequence
    buffer.append('a'); // offset alignment by 1 byte so wrap lands mid-codepoint
    for (let i = 0; i < 10; i++) buffer.append(emoji);
    const snap = buffer.snapshot();
    expect(snap.text).not.toContain('\uFFFD');
    expect(snap.retainedBytes).toBe(16);
    expect(snap.text.length).toBeGreaterThan(0);
    expect(Buffer.byteLength(snap.text, 'utf8')).toBeLessThanOrEqual(16);
    expect(snap.discardedBytes).toBeGreaterThanOrEqual(snap.totalBytes - 16);
  });
});

describe('ACP bounded stdout reader', () => {
  test('raw oversize unterminated real subprocess fails before delivering a decoded line', async () => {
    const base = acpRawReaderBudget.snapshot().usedBytes,
      child = spawn(process.execPath, ['--no-env-file', '-e', "process.stdout.write('x'.repeat(2*1024*1024));setTimeout(()=>{},10000)"], {
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    const reader = createBoundedAcpReader(child.stdout!);
    try {
      await expect(reader[Symbol.asyncIterator]().next()).rejects.toThrow('capacity');
      await reader.closed;
      expect(acpRawReaderBudget.snapshot().usedBytes).toBe(base);
    } finally {
      child.kill('SIGKILL');
      await new Promise((resolve) => child.once('close', resolve));
    }
  });

  test('fragmented UTF8, CRLF and final unterminated line are exact; current line remains charged until next', async () => {
    const source = new PassThrough(),
      reader = createBoundedAcpReader(source),
      iterator = reader[Symbol.asyncIterator](),
      base = desktopStreamBudget.snapshot().usedBytes;
    const bytes = Buffer.from('π🙂漢字\r\nlast');
    const next = iterator.next();
    for (const byte of bytes) source.write(Buffer.from([byte]));
    source.end();
    expect((await next).value).toBe('π🙂漢字');
    expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(base);
    expect((await iterator.next()).value).toBe('last');
    expect((await iterator.next()).done).toBe(true);
    await reader.closed;
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(base);
  });

  test('close retains credits until actual source close and rejects further reads', async () => {
    let finish: any;
    const source = new Readable({
        read() {},
        destroy(_error, callback) {
          finish = callback;
        },
      }),
      reader = createBoundedAcpReader(source),
      iterator = reader[Symbol.asyncIterator](),
      base = acpRawReaderBudget.snapshot().usedBytes;
    source.push(Buffer.from('held\n'));
    expect((await iterator.next()).value).toBe('held');
    reader.close();
    expect(acpRawReaderBudget.snapshot().usedBytes).toBeGreaterThan(base);
    expect((await iterator.next()).done).toBe(true);
    finish();
    await reader.closed;
    expect(acpRawReaderBudget.snapshot().usedBytes).toBe(base);
  });

  test('many short lines pull one frame at a time with bounded remainder instead of an unbounded decoded queue', async () => {
    const source = Readable.from(Array.from({ length: 1000 }, () => Buffer.from('short\n'))),
      reader = createBoundedAcpReader(source),
      iterator = reader[Symbol.asyncIterator](),
      base = acpRawReaderBudget.snapshot().usedBytes;
    for (let i = 0; i < 1000; i++) {
      expect((await iterator.next()).value).toBe('short');
      expect(acpRawReaderBudget.snapshot().usedBytes - base).toBeLessThan(16384);
    }
    expect((await iterator.next()).done).toBe(true);
    await reader.closed;
  });

  test('real short-line stdout applies backpressure while delivered frame credit is held', async () => {
    const child = spawn(
        process.execPath,
        [
          '--no-env-file',
          '-e',
          "const{once}=await import('node:events');for(let i=0;i<100000;i++){if(!process.stdout.write('short\\n'))await once(process.stdout,'drain');}process.stdout.end();",
        ],
        { stdio: ['ignore', 'pipe', 'ignore'] },
      ),
      reader = createBoundedAcpReader(child.stdout!),
      iterator = reader[Symbol.asyncIterator](),
      base = acpRawReaderBudget.snapshot().usedBytes;
    try {
      expect((await iterator.next()).value).toBe('short');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(acpRawReaderBudget.snapshot().usedBytes - base).toBeLessThan(1024 * 1024);
      let count = 1;
      for (;;) {
        const next = await iterator.next();
        if (next.done) break;
        count++;
      }
      expect(count).toBe(100000);
      await reader.closed;
    } finally {
      reader.close();
      child.kill('SIGKILL');
      if (child.exitCode === null && child.signalCode === null) await new Promise((resolve) => child.once('close', resolve));
    }
  });

  test('concurrent reads are rejected and cancellation of a pending source read settles only after disposal', async () => {
    let finish: any;
    const source = new Readable({
        read() {},
        destroy(_error, callback) {
          finish = callback;
        },
      }),
      reader = createBoundedAcpReader(source),
      iterator = reader[Symbol.asyncIterator]();
    const pending = iterator.next();
    await expect(iterator.next()).rejects.toThrow('CONCURRENT_NEXT');
    reader.close();
    let closed = false;
    void reader.closed.then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    finish();
    expect((await pending).done).toBe(true);
    await reader.closed;
    expect(closed).toBe(true);
  });

  test('natural EOF without newline keeps valid JSON delivery charged until consumer advances', async () => {
    const base = acpRawReaderBudget.snapshot().usedBytes,
      source = Readable.from([Buffer.from('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}')]),
      reader = createBoundedAcpReader(source),
      iterator = reader[Symbol.asyncIterator]();
    const delivered = await iterator.next();
    expect(JSON.parse(delivered.value!).result.ok).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(source.closed).toBe(true);
    expect(acpRawReaderBudget.snapshot().usedBytes).toBeGreaterThan(base);
    let closed = false;
    void reader.closed.then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    expect((await iterator.next()).done).toBe(true);
    await reader.closed;
    expect(acpRawReaderBudget.snapshot().usedBytes).toBe(base);
  });

  test('capacity code survives discovery stringification and local nonretry classification', () => {
    const error = new AcpStdoutCapacityError('raw frame exceeds capacity');
    expect(error.code).toBe('ACP_STDOUT_FRAME_CAPACITY');
    expect(error.message).toStartWith('ACP_STDOUT_FRAME_CAPACITY:');
    expect(findLocalResourceError(error.toString())).toBeDefined();
    expect(findLocalResourceError(error.message)).toBeDefined();
  });
});

describe('Real ACP stdio diagnostic stderr and lifecycle retries', () => {
  it('bounds 1 MiB stderr and logs only incremental metadata across two noisy turns and a quiet turn', async () => {
    const logger = createPinoLoggerMock();
    const adapter = makeAdapter(logger);
    const agent: any = {
      id: 'fixture-stderr-agent',
      type: 'acp',
      name: 'Fixture diagnostics',
      description: 'Local subprocess fixture',
      systemPrompt: null,
      acpCommand: process.execPath,
      acpArgs: JSON.stringify([fileURLToPath(new URL('../../../../shared/acp-stderr-regression-agent.mjs', import.meta.url))]),
      acpEnv: null,
      skillUseMode: 'discovery',
      injectSkillMarkdown: false,
      toolCallPermissions: [],
    };
    const connection = await adapter.openConnection({ agent });
    const observed: Array<{ retainedBytes: number; discardedBytes: number; totalBytes: number }> = [];
    const takeDiagnostics = connection.takeStderrDiagnostics!.bind(connection);
    connection.takeStderrDiagnostics = () => {
      const snapshot = takeDiagnostics();
      if (snapshot) observed.push({ retainedBytes: snapshot.retainedBytes, discardedBytes: snapshot.discardedBytes, totalBytes: snapshot.totalBytes });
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
      expect((await drain(adapter.generateStream({ agent, history: [], userPrompt: 'first', connection, keepAlive: true }))).text).toBe('first completed');
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain('totalBytes=1048576');
      const second = adapter.generateStream({ agent, history: [], userPrompt: 'second', connection, keepAlive: true });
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
      expect((await drain(adapter.generateStream({ agent, history: [], userPrompt: 'third', connection, keepAlive: true }))).text).toBe('quiet completed');
      expect(warnings()).toHaveLength(2);
      expect(connection.takeStderrDiagnostics?.()).toBeNull();
      expect(observed).toEqual([
        { retainedBytes: 65536, discardedBytes: 1048576 - 65536, totalBytes: 1048576 },
        { retainedBytes: Buffer.byteLength('defghijklmnop'), discardedBytes: 0, totalBytes: 1048576 + Buffer.byteLength('defghijklmnop') },
      ]);
    } finally {
      await adapter.closeConnection(connection);
    }
  });

  it('actual ACP adapter retries only transient setup and stops on authentication error', async () => {
    for (const kind of ['initialize-retry', 'auth-terminal'] as const) {
      const directory = await mkdtemp(join(tmpdir(), `real-${kind}-`)),
        fixture = await createAcpFixtureEndpoint({
          directory,
          ownershipMode: 'verified-pid',
          scenario: makeAcpLocalScenario(kind),
        }),
        logger = createPinoLoggerMock() as any;
      const adapter = makeAdapter(logger);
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
      let connection: any;
      try {
        if (kind === 'auth-terminal') {
          await expect(adapter.openConnection({ agent })).rejects.toThrow('authentication denied fixture');
          expect(fixture.lifecycleSequence.map((e: any) => e.method)).toEqual(['initialize', 'authenticate']);
          expect(fixture.acceptedSequence).toHaveLength(0);
        } else {
          connection = await adapter.openConnection({ agent });
          expect(fixture.lifecycleSequence.map((e: any) => e.method)).toEqual(['initialize', 'initialize', 'initialize', 'session/new']);
          expect((await drain(adapter.generateStream({ agent, history: [], userPrompt: 'LOCAL_RETRY', connection, keepAlive: true }))).text).toBe(
            'RETRY_COMPLETE_ONCE',
          );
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
});
