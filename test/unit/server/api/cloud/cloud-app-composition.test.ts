import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { CloudAppComposition } from '@/server/apps/coding-agents/cloud/domain/services/cloud-app-composition';

test('same app composition has the same digest regardless of input order; changed files change the digest', () => {
  const files = [
    { path: 'app.ts', checksum: 'sha256:' + 'a'.repeat(64) },
    { path: 'config.json', checksum: 'sha256:' + 'b'.repeat(64) },
  ];
  const base = { appId: randomUUID(), files, agencies: [{ name: 'default', deploymentRevisionId: randomUUID() }], modules: [], secrets: [] };
  const first = CloudAppComposition.create(base);
  expect(CloudAppComposition.create({ ...base, files: [...files].reverse() })).toEqual(first);
  expect(CloudAppComposition.create({ ...base, files: files.slice(1) }).digest).not.toBe(first.digest);
  expect(() => CloudAppComposition.create({ ...base, files: [files[0], files[0]] })).toThrow('Duplicate');
  const secret = { name: 'API_KEY', secretId: randomUUID(), value: 'raw-secret' };
  expect(() => CloudAppComposition.create({ ...base, secrets: [secret] })).toThrow();
});
