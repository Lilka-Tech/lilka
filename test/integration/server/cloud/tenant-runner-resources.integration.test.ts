import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { EncryptedFileVault } from '@/server/api/shared/secrets/secret-vault.service';
import { CloudPublishedBundleStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-published-bundle.store';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import { TenantFileVault } from '@/server/apps/coding-agents/cloud/outbound/tenant-file-vault';
import { CLOUD_RUN_QUEUE_NAME, CloudRunBullmqProducer } from '@/server/apps/coding-agents/cloud-tasks/outbound/cloud-run-bullmq.producer';

test('control plane and tenant roots interoperate without exposing peer files or keys', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-runner-roots-'));
  try {
    const keys = { a: randomBytes(32), b: randomBytes(32) };
    const apiVault = new TenantFileVault(root, { a: keys.a.toString('base64'), b: keys.b.toString('base64') });
    const refs = {
      a: await apiVault.put('a', 'fixture', 1, 'value-a'),
      b: await apiVault.put('b', 'fixture', 1, 'value-b'),
    };
    const apiBundles = new CloudPublishedBundleStore(root, true);
    const bundles = {
      a: await apiBundles.put('a', Buffer.from('bundle-a')),
      b: await apiBundles.put('b', Buffer.from('bundle-b')),
    };
    for (const [tenant, peer] of [
      ['a', 'b'],
      ['b', 'a'],
    ] as const) {
      const tenantRoot = join(root, tenant);
      const vault = new EncryptedFileVault(tenantRoot, keys[tenant]);
      const runnerBundles = new CloudPublishedBundleStore(tenantRoot);
      expect(await vault.get(refs[tenant])).toBe('value-' + tenant);
      await expect(vault.get(refs[peer])).rejects.toThrow();
      await expect(new EncryptedFileVault(join(root, peer), keys[tenant]).get(refs[peer])).rejects.toThrow();
      expect(Buffer.from(await runnerBundles.read(bundles[tenant], tenant)).toString()).toBe('bundle-' + tenant);
      await expect(runnerBundles.read(bundles[peer], peer)).rejects.toThrow();
      const output = await new LocalCloudArtifactStore(tenantRoot, keys[tenant]).put(tenant, 'run', Buffer.from('output-' + tenant));
      const apiArtifacts = new LocalCloudArtifactStore(root, randomBytes(32), true);
      const token = apiArtifacts.sign(output.objectKey, tenant);
      expect(Buffer.from(await apiArtifacts.download(token, tenant)).toString()).toBe('output-' + tenant);
      await expect(apiArtifacts.download(token, peer)).rejects.toThrow();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test.skipIf(!process.env.TEST_T01_REDIS_A || !process.env.TEST_T01_REDIS_B)(
  'dispatches real BullMQ jobs only to the configured tenant Redis',
  async () => {
    const urls = { a: process.env.TEST_T01_REDIS_A!, b: process.env.TEST_T01_REDIS_B! };
    const oldRoutes = process.env.CLOUD_TENANT_REDIS_URLS;
    process.env.CLOUD_TENANT_REDIS_URLS = JSON.stringify(urls);
    const producer = new CloudRunBullmqProducer();
    const readers = Object.entries(urls).map(([tenant, url]) => {
      const redis = new IORedis(url);
      return { tenant, redis, queue: new Queue(CLOUD_RUN_QUEUE_NAME, { connection: redis }) };
    });
    try {
      for (const tenantId of ['a', 'b', 'unmapped']) {
        await producer.enqueue({ tenantId, runId: 'run-' + tenantId, deploymentRevisionId: 'revision-' + tenantId, priority: 0 });
      }
      for (const { tenant, queue } of readers) {
        const ids = (await queue.getJobs(['waiting'])).map((job) => job.id);
        expect(ids).toEqual(['run-' + tenant]);
      }
    } finally {
      await producer.onModuleDestroy();
      for (const { queue, redis } of readers) {
        await queue.close();
        redis.disconnect();
      }
      if (oldRoutes === undefined) delete process.env.CLOUD_TENANT_REDIS_URLS;
      else process.env.CLOUD_TENANT_REDIS_URLS = oldRoutes;
    }
  },
  10_000,
);
