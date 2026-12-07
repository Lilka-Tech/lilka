import { afterEach, describe, expect, it } from 'bun:test';
import { EncryptedEnvironmentVault, WorkloadSecretBroker } from '@/server/api/shared/secrets/secret-vault.service';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { PayloadMapperService } from '@/server/apps/coding-agents/cloud/domain/services/payload-mapper.service';
import { CloudRedactionService } from '@/server/apps/coding-agents/cloud/domain/services/redaction.service';
import { WebhookEndpointService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-endpoint.service';
import { WebhookSecurityService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-security.service';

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
    await expect(service.ingest('public', 'secret', { body: 'payload-too-large' })).rejects.toThrow('exceeds 8 bytes');
    process.env.CLOUD_WEBHOOK_MAX_PAYLOAD_BYTES = previous;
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

describe('egress policy', () => {
  it('blocks credentials, non-HTTPS, and non-allowlisted hosts before DNS', async () => {
    const policy = new EgressPolicyService();
    await expect(policy.assertAllowed('http://example.com/callback', ['example.com'])).rejects.toThrow('Only credential-free HTTPS');
    await expect(policy.assertAllowed('https://user:pass@example.com/callback', ['example.com'])).rejects.toThrow('Only credential-free HTTPS');
    await expect(policy.assertAllowed('https://evil.test/callback', ['example.com'])).rejects.toThrow('not allowlisted');
    await expect(policy.assertAllowed('https://127.0.0.1/callback', ['127.0.0.1'])).rejects.toThrow('Private and metadata');
    await expect(policy.assertAllowed('https://169.254.169.254/latest', ['169.254.169.254'])).rejects.toThrow('Private and metadata');
  });
});
