import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { PassThrough, Readable } from 'node:stream';
import { AcpStdoutCapacityError, acpRawReaderBudget, createBoundedAcpReader } from '@/server/lilka/messages/domain/services/acp-bounded-reader';
import { desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';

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

test('capacity code survives discovery stringification and local nonretry classification', async () => {
  const { findLocalResourceError } = await import('@/server/shared/helpers/local-resource-error');
  const error = new AcpStdoutCapacityError('raw frame exceeds capacity');
  expect(error.code).toBe('ACP_STDOUT_FRAME_CAPACITY');
  expect(error.message).toStartWith('ACP_STDOUT_FRAME_CAPACITY:');
  expect(findLocalResourceError(error.toString())).toBeDefined();
  expect(findLocalResourceError(error.message)).toBeDefined();
});
