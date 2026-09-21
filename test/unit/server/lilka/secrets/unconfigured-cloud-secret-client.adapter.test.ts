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

test('offline cloud denies user and shared secret access and rejects their downloads', async () => {
  const client = new UnconfiguredCloudSecretClient();
  expect(await client.verifyUserAccess('user')).toEqual({ allowed: false, entitled: false });
  expect(await client.verifySharedAccess('user', 'secret')).toEqual({ allowed: false, entitled: false, shared: false });
  await expect(client.downloadUserSecret('user', 'secret')).rejects.toBeInstanceOf(ServiceUnavailableException);
  await expect(client.downloadSharedSecret('user', 'secret')).rejects.toBeInstanceOf(ServiceUnavailableException);
});

test('offline cloud denies user_project access and rejects its download', async () => {
  const client = new UnconfiguredCloudSecretClient();
  expect(await client.verifyUserProjectAccess('user', 'project')).toEqual({ allowed: false, entitled: false });
  await expect(client.downloadUserProjectSecret('user', 'project', 'secret')).rejects.toBeInstanceOf(ServiceUnavailableException);
});
