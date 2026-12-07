/** Bounded deterministic ACP fixture contracts. */
import { expect, it } from 'bun:test';
import { Writable } from 'node:stream';
import { validateAcpScenario } from '../fixtures/acp/scenario.mjs';
import { runBoundedStderrStream, stderrFrame } from '../fixtures/acp/stderr-stream.mjs';

const base = {
  version: 1,
  id: 'validation',
  watchdogMs: 60000,
  turns: [{ steps: [] }],
};
it('watchdog extensions require a named bounded lifecycle profile', () => {
  expect(() => validateAcpScenario({ ...base, watchdogMs: 150000 })).toThrow('WATCHDOG');
  expect(() =>
    validateAcpScenario({
      ...base,
      watchdogMs: 150001,
      lifetimeProfile: 'warm-ttl',
    }),
  ).toThrow('WATCHDOG');
  expect(() => validateAcpScenario({ ...base, lifetimeProfile: 'arbitrary' })).toThrow('LIFETIME_PROFILE');
  expect(
    validateAcpScenario({
      ...base,
      watchdogMs: 150000,
      lifetimeProfile: 'warm-ttl',
    }).watchdogMs,
  ).toBe(150000);
  expect(
    validateAcpScenario({
      ...base,
      watchdogMs: 120000,
      lifetimeProfile: 'capacity-cancel',
    }).watchdogMs,
  ).toBe(120000);
});
it('continuous producer awaits backpressure and preserves fragmented Unicode bytes', async () => {
  let bytes = 0,
    pending = 0,
    peak = 0;
  const chunks: Buffer[] = [];
  const stream = new Writable({
    highWaterMark: 32,
    write(chunk, _encoding, callback) {
      pending++;
      peak = Math.max(peak, pending);
      chunks.push(Buffer.from(chunk));
      bytes += chunk.length;
      setTimeout(() => {
        pending--;
        callback();
      }, 1);
    },
  });
  const events: any[] = [];
  const output = await runBoundedStderrStream({
    stream,
    frames: 64,
    intervalMs: 1,
    notify: (event) => events.push(event),
  });
  await new Promise<void>((resolve, reject) => {
    stream.once('error', reject);
    stream.end(resolve);
  });
  const marker = Buffer.from('\nSTDERR_STREAM_COMPLETE_64:π🙂\n');
  expect(output.totalBytes).toBe(64 * 4096 + marker.length);
  expect(bytes).toBe(output.totalBytes);
  expect(peak).toBe(1);
  const all = Buffer.concat(chunks);
  for (let i = 0; i < 64; i++) expect(all.subarray(i * 4096, (i + 1) * 4096).equals(stderrFrame(i))).toBe(true);
  expect(all.subarray(-marker.length).equals(marker)).toBe(true);
  expect(all.toString('utf8')).not.toContain('\uFFFD');
  expect(events.filter((e) => e.type === 'stderr-stream-complete')).toHaveLength(1);
});
it('producer abort stops finite output without complete-success event', async () => {
  const abort = new AbortController();
  let bytes = 0;
  const events: any[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes >= 4096) abort.abort(Error('fixture-stop'));
      callback();
    },
  });
  const output = await runBoundedStderrStream({
    stream,
    frames: 1024,
    intervalMs: 1,
    signal: abort.signal,
    notify: (event) => events.push(event),
  });
  expect(output.status).toBe('cancelled');
  expect(bytes).toBeLessThan(1024 * 4096);
  expect(events.some((e) => e.type === 'stderr-stream-complete')).toBe(false);
  expect(events.filter((e) => e.type === 'stderr-stream-cancelled')).toHaveLength(1);
  stream.end();
});

it('readiness completion awaits matching PID/nonce exit before accepting its disposable lane', async () => {
  const { assertCompletedReadinessProbe } = await import('./acp-local-closure.mjs');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const f: any = {
    nonce: 'private-nonce',
    probeSequence: [{ pid: 101 }],
    oracleErrors: [],
    acceptedSequence: [],
    lifecycleSequence: [
      { pid: 101, method: 'initialize' },
      { pid: 101, method: 'session/new' },
    ],
    events: [{ pid: 101, type: 'readiness-probe-complete' }],
    waitForEvent: async (predicate: any) => {
      expect(predicate({ type: 'exit', pid: 102, nonce: 'private-nonce', code: 0 })).toBe(false);
      expect(predicate({ type: 'exit', pid: 101, nonce: 'wrong', code: 0 })).toBe(false);
      await gate;
      const event = { type: 'exit', pid: 101, nonce: 'private-nonce', code: 0 };
      expect(predicate(event)).toBe(true);
      f.events.push(event);
      return event;
    },
  };
  let done = false;
  const pending = assertCompletedReadinessProbe(f).then((value) => {
    done = true;
    return value;
  });
  await Promise.resolve();
  expect(done).toBe(false);
  release();
  expect((await pending).inferenceLane).toBe('explicit-readiness-not-business');
  expect(done).toBe(true);
});

it('capacity consumes public start runId and never mistakes database id for its cleanup owner', async () => {
  const { StartConversationGenerationResponseSchema } = await import('@/server/lilka/messages/inbound/dtos/message.dto');
  const { requireStartedRunId } = await import('./acp-capacity-campaign.mjs');
  const runId = 'f124deed-6000-4000-8000-000000000001',
    foreignId = 'f124deed-6000-4000-8000-000000000002';
  const publicResponse = StartConversationGenerationResponseSchema.parse({
    runId,
    conversationId: 'f124deed-6000-4000-8000-000000000003',
    agentId: 'f124deed-6000-4000-8000-000000000004',
    status: 'pending',
    startedAt: new Date().toISOString(),
  });
  expect(requireStartedRunId(publicResponse)).toBe(runId);
  expect(requireStartedRunId({ ...publicResponse, id: foreignId })).toBe(runId);
  for (const invalid of [{ id: runId }, { runId: undefined, id: runId }, { runId: 'not-a-uuid' }, { runId: '' }, null])
    expect(() => requireStartedRunId(invalid)).toThrow('START_RESPONSE_RUN_ID_REQUIRED');
  const cancelled: string[] = [],
    queried: string[] = [];
  const client = {
    start: async () => publicResponse,
    cancel: async (input: { runId: string }) => {
      cancelled.push(input.runId);
    },
    query: async (input: { runId: string }) => {
      queried.push(input.runId);
    },
  };
  const owner = requireStartedRunId(await client.start());
  await client.query({ runId: owner });
  await client.cancel({ runId: owner });
  expect(cancelled).toEqual([runId]);
  expect(queried).toEqual([runId]);
});
