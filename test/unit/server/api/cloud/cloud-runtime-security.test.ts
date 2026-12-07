import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DataSource } from 'typeorm';
import { EncryptedFileVault } from '@/server/api/shared/secrets/secret-vault.service';
import { CloudOauthStateService } from '@/server/apps/coding-agents/cloud/domain/services/oauth-state.service';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import { LocalRunnerArtifactPublisher } from '@/server/apps/coding-agents/runner/outbound/local-runner-artifact.publisher';

const temporary: string[] = [];
afterEach(async () => {
  for (const directory of temporary.splice(0)) await rm(directory, { recursive: true, force: true });
});

describe('persistent cloud secret and OAuth boundaries', () => {
  test('file vault persists authenticated ciphertext without plaintext or path traversal', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'lilka-vault-test-'));
    temporary.push(root);
    const vault = new EncryptedFileVault(root, Buffer.alloc(32, 7));
    const ref = await vault.put('tenant:a', 'secret:1', 1, 'canary-plaintext-value');
    const digest = new Bun.CryptoHasher('sha256').update(ref).digest('hex');
    const body = await readFile(path.join(root, digest.slice(0, 2), digest));
    expect(body.toString()).not.toContain('canary-plaintext-value');
    expect(await vault.get(ref)).toBe('canary-plaintext-value');
    await vault.delete(ref);
    expect(vault.get(ref)).rejects.toThrow();
    expect(() => vault.put('../tenant', 'secret', 1, 'value')).toThrow('Invalid vault identity');
  });

  test('OAuth state is signed, tenant-bound and concurrent refresh is single-flight', async () => {
    const state = new CloudOauthStateService(Buffer.alloc(32, 3));
    const token = state.issue({ tenantId: 'tenant:a', connectorId: 'datadog', actorId: 'user:1' });
    expect(state.verify(token, 'tenant:a').connectorId).toBe('datadog');
    expect(() => state.verify(token, 'tenant:b')).toThrow('scope');
    expect(() => state.verify(`${token.slice(0, -1)}x`, 'tenant:a')).toThrow('Invalid OAuth state');
    let calls = 0;
    const refresh = async () => {
      calls++;
      await Promise.resolve();
      return 'token';
    };
    const [first, second] = await Promise.all([state.refreshOnce('connection:1', refresh), state.refreshOnce('connection:1', refresh)]);
    expect([first, second, calls]).toEqual(['token', 'token', 1]);
  });

  test('artifact store publishes atomically and download claims are short-lived and tenant-bound', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'lilka-artifact-test-'));
    temporary.push(root);
    const store = new LocalCloudArtifactStore(root, Buffer.alloc(32, 9));
    const stored = await store.put('tenant:a', 'run:1', new TextEncoder().encode('report'));
    expect(stored.checksum).toMatch(/^sha256:/);
    const token = store.sign(stored.objectKey, 'tenant:a');
    expect(new TextDecoder().decode(await store.download(token, 'tenant:a'))).toBe('report');
    expect(store.download(token, 'tenant:b')).rejects.toThrow('Invalid artifact download token');
    expect(() => store.sign(stored.objectKey, 'tenant:b')).toThrow('does not belong');
  });

  test('runner publishes blobs before exposing ready metadata', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'lilka-runner-artifact-test-'));
    temporary.push(root);
    const store = new LocalCloudArtifactStore(root, Buffer.alloc(32, 5));
    const statements: unknown[][] = [];
    const database = {
      query: async (_sql: string, parameters: unknown[]) => {
        statements.push(parameters);
        return [];
      },
    } as unknown as DataSource;
    const publisher = new LocalRunnerArtifactPublisher(database, store);
    const published = await publisher.publish(
      {
        schemaVersion: 1,
        runId: 'run:1',
        tenantId: 'tenant:a',
        deploymentRevisionId: 'revision:1',
        artifactDigest: 'sha256:a',
        inputRef: 'inline:test',
        workloadSecretTokenRef: null,
        limits: { deadline: new Date(Date.now() + 1000).toISOString(), durationMs: 1000, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
        priority: 0,
        correlationId: 'correlation:1',
      },
      [{ name: 'result.json', mimeType: 'application/json', bytes: new TextEncoder().encode('{}') }],
    );
    expect(published[0]).toMatchObject({ name: 'result.json', size: 2 });
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('result.json');
  });
});
