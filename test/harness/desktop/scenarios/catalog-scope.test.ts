import { expect, test } from 'bun:test';
import { assertCatalogScope, readCatalogPages } from './catalog-scope.mjs';

const row = (id: string, project = 'a') => ({ id, originProjectId: project, scope: 'project', fileCount: 3 });
test('catalog scope oracle rejects foreign, hydrated, duplicate, missing and unordered metadata', () => {
  expect(assertCatalogScope([row('1'), row('2')], ['2', '1'], 'a').items).toBe(2);
  for (const items of [[row('1', 'b')], [{ ...row('1'), files: [] }], [{ ...row('1'), content: 'secret' }], [row('1'), row('1')], [row('2'), row('1')]])
    expect(() => assertCatalogScope(items, items.length === 1 ? ['1'] : ['1', '2'], 'a')).toThrow();
  expect(() => assertCatalogScope([row('1')], ['1', '2'], 'a')).toThrow('IDS');
  expect(assertCatalogScope([], [], 'a').items).toBe(0);
});
test('catalog pages follow actual keyset cursor and reject cycles, oversized and multiple rows', async () => {
  const seen: any[] = [];
  const client = {
    skillRouter: {
      querySkillCatalog: {
        query: async (input) => {
          seen.push(input);
          return input.cursor ? { items: [row('2')], nextCursor: null } : { items: [row('1')], nextCursor: '1' };
        },
      },
    },
  };
  const result = await readCatalogPages(client, { projectId: 'a', includeGlobal: false });
  expect(result.pages).toBe(2);
  expect(seen.map((i) => i.cursor)).toEqual([null, '1']);
  expect(seen.every((i) => i.limit === 1 && i.projectId === 'a' && i.includeGlobal === false)).toBe(true);
  for (const response of [
    { items: [row('1')], nextCursor: 'other' },
    { items: [row('1'), row('2')], nextCursor: null },
    { items: [{ ...row('1'), description: 'x'.repeat(65536) }], nextCursor: null },
  ])
    await expect(readCatalogPages({ skillRouter: { querySkillCatalog: { query: async () => response } } }, {})).rejects.toThrow();
  await expect(readCatalogPages({ skillRouter: { querySkillCatalog: { query: async () => ({ items: [row('1')], nextCursor: '1' }) } } }, {})).rejects.toThrow(
    'CURSOR',
  );
});
