import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { HistorySegmentBuffer } from '@/client/lilka/electron/history-segment-buffer';
import type { CapturedHistory } from '@/server/lilka/memories/domain/services/history.service';

const event = (sequence: number, seconds = sequence): CapturedHistory => ({
  deviceId: randomUUID(),
  policyVersion: 1,
  sessionId: randomUUID(),
  sequence,
  observedAt: new Date(seconds * 1000).toISOString(),
  localDate: '1970-01-01',
  appId: 'fixture',
  title: 'Fixture',
  text: `Evidence ${sequence}`,
  accessibilityAvailable: true,
});

it('batches until the configured interval and retries identical immutable content', async () => {
  const buffer = new HistorySegmentBuffer();
  buffer.authorize('principal', 'device', 1);
  const first = event(0);
  expect(buffer.append(first, 0, 300)).toBe(true);
  first.text = 'Mutated by caller';
  expect(buffer.append(event(1), 15000, 300)).toBe(true);
  expect(buffer.due(299999, 300)).toBe(false);
  expect(buffer.due(300000, 300)).toBe(true);
  const bodies: string[] = [];
  expect(
    await buffer.flush(async (events) => {
      bodies.push(JSON.stringify(events));
      return false;
    }),
  ).toBe(false);
  expect(buffer.size).toBe(2);
  expect(
    await buffer.flush(async (events) => {
      bodies.push(JSON.stringify(events));
      return true;
    }),
  ).toBe(true);
  expect(bodies[0]).toBe(bodies[1]);
  expect(bodies[0]).not.toContain('Mutated by caller');
  expect(buffer.size).toBe(0);
});

it('bounds count, aggregate bytes and observed interval', () => {
  const buffer = new HistorySegmentBuffer(2048, 2);
  expect(buffer.append(event(0), 0, 300)).toBe(true);
  expect(buffer.append(event(1, 301), 1, 300)).toBe(false);
  expect(buffer.append({ ...event(1), text: 'x'.repeat(2048) }, 1, 300)).toBe(false);
  expect(buffer.append(event(1), 1, 300)).toBe(true);
  expect(buffer.append(event(2), 2, 300)).toBe(false);
});

it('discards pending content on policy or principal change and ignores stale acknowledgments', async () => {
  const buffer = new HistorySegmentBuffer();
  buffer.authorize('A', 'device', 1);
  buffer.append(event(0), 0, 300);
  let resolve!: (accepted: boolean) => void;
  const send = mock(
    () =>
      new Promise<boolean>((done) => {
        resolve = done;
      }),
  );
  const first = buffer.flush(send);
  const repeated = buffer.flush(send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(buffer.authorize('B', 'device', 1)).toBe(true);
  expect(buffer.size).toBe(0);
  resolve(true);
  expect(await first).toBe(false);
  expect(await repeated).toBe(false);
  expect(buffer.append(event(0), 0, 300)).toBe(true);
  expect(buffer.authorize('B', 'device', 1)).toBe(false);
  expect(buffer.size).toBe(1);
  expect(buffer.authorize('B', 'device', 2)).toBe(true);
  expect(buffer.size).toBe(0);
});
