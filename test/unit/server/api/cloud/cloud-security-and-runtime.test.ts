import { afterEach, describe, expect, it, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DataSource } from 'typeorm';
import { EncryptedEnvironmentVault, EncryptedFileVault, WorkloadSecretBroker } from '@/server/api/shared/secrets/secret-vault.service';
import { CloudAppComposition } from '@/server/apps/coding-agents/cloud/domain/services/cloud-app-composition';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { CloudOauthStateService } from '@/server/apps/coding-agents/cloud/domain/services/oauth-state.service';
import { PayloadMapperService } from '@/server/apps/coding-agents/cloud/domain/services/payload-mapper.service';
import { CloudRedactionService } from '@/server/apps/coding-agents/cloud/domain/services/redaction.service';
import { WebhookEndpointService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-endpoint.service';
import { WebhookSecurityService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-security.service';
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
    await expect(vault.get(ref)).rejects.toThrow();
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
    await expect(store.download(token, 'tenant:b')).rejects.toThrow('Invalid artifact download token');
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

describe('cloud webhook security', () => {
  it('rejects oversized ingress before endpoint lookup or dispatch', async () => {
    const previous = process.env.CLOUD_WEBHOOK_MAX_PAYLOAD_BYTES;
    process.env.CLOUD_WEBHOOK_MAX_PAYLOAD_BYTES = '8';
    const endpoints = {
      findOneBy: async () => {
        throw new Error('must not query');
      },
    };
    const service = new WebhookEndpointService(
      endpoints as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { assertProjectInTenant: async () => {} } as never,
    );
    try {
      await expect(service.ingest('public', 'secret', { body: 'payload-too-large' })).rejects.toThrow('exceeds 8 bytes');
    } finally {
      if (previous === undefined) delete process.env.CLOUD_WEBHOOK_MAX_PAYLOAD_BYTES;
      else process.env.CLOUD_WEBHOOK_MAX_PAYLOAD_BYTES = previous;
    }
  });

  const security = new WebhookSecurityService();

  it('hashes secrets and verifies signed recent payloads', () => {
    const secret = security.generateSecret();
    expect(secret).toStartWith('whsec_');
    expect(security.matchesSecret(secret, security.hashSecret(secret))).toBe(true);
    const timestamp = 1_800_000_000;
    const signature = security.sign(secret, timestamp, '{"event":"alert"}');
    expect(security.verifySignature(secret, timestamp, '{"event":"alert"}', signature, timestamp * 1000)).toBe(true);
    expect(security.verifySignature(secret, timestamp, '{"event":"changed"}', signature, timestamp * 1000)).toBe(false);
    expect(security.verifySignature(secret, timestamp, '{"event":"alert"}', signature, timestamp * 1000 + 301_000)).toBe(false);
  });

  it('maps allowed paths and rejects prototype traversal and oversized input', () => {
    const mapper = new PayloadMapperService();
    expect(mapper.map({ alert: { title: 'Database down' } }, { title: 'alert.title' })).toEqual({ title: 'Database down' });
    expect(() => mapper.map({ alert: {} }, { title: 'alert.missing' })).toThrow('Missing payload field');
    expect(() => mapper.map({}, { title: '__proto__.polluted' })).toThrow('Unsafe payload path');
    expect(() => mapper.map({ body: 'x'.repeat(16_385) }, { body: 'body' })).toThrow('Payload field too large');
  });

  it('redacts sensitive keys and known secret values recursively', () => {
    const service = new CloudRedactionService();
    expect(service.sanitize({ authorization: 'Bearer value', nested: { message: 'failed with canary-123' } }, ['canary-123'])).toEqual({
      authorization: '[REDACTED]',
      nested: { message: 'failed with [REDACTED]' },
    });
  });
});

describe('cloud secret lifecycle', () => {
  afterEach(() => delete process.env.CLOUD_VAULT_MASTER_KEY);

  it('keeps plaintext out of the vault reference and enforces one-shot workload tokens', async () => {
    process.env.CLOUD_VAULT_MASTER_KEY = Buffer.alloc(32, 7).toString('base64');
    const vault = new EncryptedEnvironmentVault();
    const ref = await vault.put('tenant-a', 'secret-a', 1, 'canary-value');
    expect(ref).not.toContain('canary-value');
    expect(await vault.get(ref)).toBe('canary-value');

    const broker = new WorkloadSecretBroker();
    const issued = broker.issue('tenant-a', 'run-a');
    expect(() => broker.consume(issued.token, 'tenant-b', 'run-a')).toThrow('Invalid workload secret token');
    expect(() => broker.consume(issued.token, 'tenant-a', 'run-a')).toThrow('Invalid workload secret token');
  });
});

describe('egress policy & app composition', () => {
  it('blocks credentials, non-HTTPS, and non-allowlisted hosts before DNS', async () => {
    const policy = new EgressPolicyService();
    await expect(policy.assertAllowed('http://example.com/callback', ['example.com'])).rejects.toThrow('Only credential-free HTTPS');
    await expect(policy.assertAllowed('https://user:pass@example.com/callback', ['example.com'])).rejects.toThrow('Only credential-free HTTPS');
    await expect(policy.assertAllowed('https://evil.test/callback', ['example.com'])).rejects.toThrow('not allowlisted');
    await expect(policy.assertAllowed('https://127.0.0.1/callback', ['127.0.0.1'])).rejects.toThrow('Private and metadata');
    await expect(policy.assertAllowed('https://169.254.169.254/latest', ['169.254.169.254'])).rejects.toThrow('Private and metadata');
  });

  test('same app composition has the same digest regardless of input order; changed files change the digest', () => {
    const files = [
      { path: 'app.ts', checksum: `sha256:${'a'.repeat(64)}` },
      { path: 'config.json', checksum: `sha256:${'b'.repeat(64)}` },
    ];
    const base = { appId: randomUUID(), files, agencies: [{ name: 'default', deploymentRevisionId: randomUUID() }], modules: [], secrets: [] };
    const first = CloudAppComposition.create(base);
    expect(CloudAppComposition.create({ ...base, files: [...files].reverse() })).toEqual(first);
    expect(CloudAppComposition.create({ ...base, files: files.slice(1) }).digest).not.toBe(first.digest);
    expect(() => CloudAppComposition.create({ ...base, files: [files[0], files[0]] })).toThrow('Duplicate');
    const secret = { name: 'API_KEY', secretId: randomUUID(), value: 'raw-secret' };
    expect(() => CloudAppComposition.create({ ...base, secrets: [secret] })).toThrow();
  });
});
