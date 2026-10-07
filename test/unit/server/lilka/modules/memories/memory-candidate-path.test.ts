import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { z } from 'zod';
import { MemoryCandidateInputSchema, MemoryCandidatePathSchema } from '@/server/lilka/memories/domain/memory-candidate.types';
import { MemoryCandidateService } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { nativeMemoryPath } from '@/server/lilka/memories/domain/services/native-memory-identity';

const valid = ['memory.md', 'decisions/storage.md', 'context/área/decisão.md', '知识/项目.md', 'preferences/collaboration style.md'];
const invalid = [
  '',
  'storage.md',
  'memory',
  'decisions/storage',
  'decisions/storage.MD',
  '/etc/secret.md',
  'C:/secret/page.md',
  '\\server\\secret.md',
  'topics\\page.md',
  'topics//page.md',
  'topics/../page.md',
  '../topics/page.md',
  'topics/./page.md',
  '.agents/topics.md',
  'topics/.hidden/page.md',
  'topics/.page.md',
  'topics/page.md/',
  'topics/page\n.md',
  'memory.md\n',
  'topics/page.md\n',
  'topics/page\0.md',
  'topics/page\x7F.md',
  `topics/${'a'.repeat(1020)}.md`,
];
const candidate = (path: string) => ({
  kind: 'context',
  title: 'Storage',
  claims: [{ text: 'Verified storage.', sourceIds: ['00000000-0000-4000-8000-000000000001'], basis: 'observation' }],
  knowledgeScope: 'project',
  reason: 'Captured evidence',
  operation: { type: 'create', path, body: 'Verified storage.' },
});
it('accepts the concise principal and canonical Unicode secondary paths without normalizing identity', () => {
  for (const path of valid) {
    expect(MemoryCandidateInputSchema.parse(candidate(path)).operation).toMatchObject({ path });
    expect(nativeMemoryPath(path)).toBe(path);
  }
});
it('rejects missing Markdown extensions, nonprincipal root documents and unsafe native paths before publication', () => {
  for (const path of invalid) {
    expect(MemoryCandidateInputSchema.safeParse(candidate(path)).success).toBe(false);
    expect(() => nativeMemoryPath(path)).toThrow();
  }
});
it('exports JSON schema with the same path restrictions so providers see a usable contract', () => {
  const schema = z.toJSONSchema(MemoryCandidateInputSchema) as any;
  const operations = schema.properties.operation.oneOf ?? schema.properties.operation.anyOf;
  const path = operations.find((item: any) => item.properties.type.const === 'create').properties.path;
  expect(path.description).toContain('category/name.md');
  expect(path.maxLength).toBe(1024);
  expect(typeof path.pattern).toBe('string');
  const pattern = new RegExp(path.pattern);
  for (const input of valid) expect(pattern.test(input)).toBe(true);
  for (const input of invalid.filter((input) => input.length <= 1024)) expect(pattern.test(input)).toBe(false);
  expect(MemoryCandidatePathSchema.safeParse('memory.md').success).toBe(true);
});
it('does not admit credential fields through strict parsing and rejects recognizable secrets before touching storage', async () => {
  expect(MemoryCandidateInputSchema.safeParse({ ...candidate('context/storage.md'), apiKey: 'synthetic-only-fixture-key' }).success).toBe(false);
  let touched = 0;
  const service = new MemoryCandidateService(
    {
      query: () => {
        touched++;
        throw new Error('Unexpected storage access');
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  await expect(
    service.publish('synthetic-task', [
      { ...candidate('context/storage.md'), operation: { type: 'create', path: 'context/storage.md', body: 'api_key=synthetic-only-fixture-key' } },
    ]),
  ).rejects.toThrow('LEARNING_CONTAINS_RECOGNIZED_SECRET');
  expect(touched).toBe(0);
});
