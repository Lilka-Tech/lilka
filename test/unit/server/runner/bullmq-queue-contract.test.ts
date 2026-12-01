import { expect, it } from 'bun:test';
import { Queue, Worker } from 'bullmq';

it('installed BullMQ rejects the historical colon queue before network access', () => {
  expect(() => new Queue('lilka:cloud-runs')).toThrow('Queue name cannot contain :');
  expect(
    () =>
      new Worker('lilka:cloud-runs', async () => {}, {
        connection: { host: '127.0.0.1' },
        autorun: false,
      }),
  ).toThrow('Queue name cannot contain :');
});
