/** Run in candidate Linux image: real isolated Redis prefix, no Postgres/run claims. */
const { Queue, Worker } = require('bullmq');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
(async () => {
  const url = new URL(process.env.REDIS_URL);
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    maxRetriesPerRequest: null,
  };
  const prefix = `fixture-${randomUUID()}`,
    runId = randomUUID();
  let resolve;
  const processed = new Promise((r) => (resolve = r));
  const queue = new Queue('lilka-cloud-runs', { connection, prefix });
  const worker = new Worker('lilka-cloud-runs', async (job) => resolve(job.id), { connection, prefix });
  let timer;
  try {
    await worker.waitUntilReady();
    await queue.add('dispatch', { runId }, { jobId: runId, removeOnComplete: true });
    assert.equal(await Promise.race([processed, new Promise((_, reject) => (timer = setTimeout(() => reject(Error('Redis fixture timeout')), 10000)))]), runId);
    await assert.rejects(() => queue.add('dispatch', {}, { jobId: 'invalid:colon' }), /Custom Id cannot contain :/);
    console.log(
      JSON.stringify({
        realRedis: true,
        canonicalQueueAccepted: true,
        uuidJobProcessed: true,
        colonJobRejected: true,
      }),
    );
  } finally {
    clearTimeout(timer);
    await worker.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
})().catch(() => {
  console.error('Redis validation failed');
  process.exitCode = 1;
});
