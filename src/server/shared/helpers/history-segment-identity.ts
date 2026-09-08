import { createHash } from 'node:crypto';
import { type CapturedHistory, CapturedHistorySchema } from '../schemas/history-capture.schema';

/** Canonical schema order is shared by sender and receiver. */
export function historySegmentIdentity(principalId: string, input: readonly CapturedHistory[]) {
  if (!input.length || input.length > 60) throw new Error('Invalid capture segment size');
  const events = input.map((event) => CapturedHistorySchema.parse(event));
  const hash = createHash('sha256').update(JSON.stringify(events)).digest('hex');
  const first = events[0]!;
  return {
    hash,
    segmentId: createHash('sha256')
      .update(JSON.stringify([principalId, first.deviceId, first.sessionId, hash]))
      .digest('hex'),
  };
}
