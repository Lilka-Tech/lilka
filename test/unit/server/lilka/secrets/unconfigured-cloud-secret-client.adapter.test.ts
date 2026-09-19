import { expect, test } from 'bun:test';
import { ServiceUnavailableException } from '@nestjs/common';
import { UnconfiguredCloudSecretClient } from '@/server/lilka/secrets/outbound/adapters/unconfigured-cloud-secret-client.adapter';

test('offline cloud verification denies membership and entitlement without a transport', async () => {
  const client = new UnconfiguredCloudSecretClient();
  expect(await client.verifyLink('project')).toEqual({ allowed: false, role: null, entitled: false });
});

test('offline cloud downloads reject without exposing a secret value', async () => {
  const client = new UnconfiguredCloudSecretClient();
  await expect(client.downloadSecret('project', 'secret')).rejects.toBeInstanceOf(ServiceUnavailableException);
  await expect(client.downloadSecret('project', 'secret')).rejects.toThrow('Cloud secret client is not configured');
});
