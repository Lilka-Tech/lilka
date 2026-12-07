import { expect, it } from 'bun:test';
import { resolveMarketplaceCatalogRevision } from '@/server/lilka/skills/outbound/adapters/catalog/marketplace-catalog-revision';

it('pins official index and skills to a shared immutable revision and preserves custom URLs', async () => {
  const previous = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return Response.json({ object: { sha: 'a'.repeat(40) } });
  }) as typeof fetch;
  try {
    const [index, skills] = await Promise.all(
      ['index', 'skills'].map((name) =>
        resolveMarketplaceCatalogRevision(`https://raw.githubusercontent.com/Lilka-Tech/lilka/main/src/assets/marketplace/catalog/${name}.json`),
      ),
    );
    expect(calls).toHaveLength(1);
    expect(index).toContain(`/${'a'.repeat(40)}/src/assets/marketplace/catalog/index.json`);
    expect(skills).toContain(`/${'a'.repeat(40)}/src/assets/marketplace/catalog/skills.json`);
    expect(new URL('../metadata/snapshot.json', index).pathname).toBe(`/Lilka-Tech/lilka/${'a'.repeat(40)}/src/assets/marketplace/metadata/snapshot.json`);
    expect(await resolveMarketplaceCatalogRevision('https://fixture.invalid/catalog/index.json')).toBe('https://fixture.invalid/catalog/index.json');
    expect(await resolveMarketplaceCatalogRevision(index)).toBe(index);
    expect(calls).toHaveLength(1);
  } finally {
    globalThis.fetch = previous;
  }
});
it('rejects failed revision resolution without substituting unsigned data', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => new Response('', { status: 429 })) as typeof fetch;
  try {
    await expect(
      resolveMarketplaceCatalogRevision('https://raw.githubusercontent.com/Lilka-Tech/lilka/limited/src/assets/marketplace/catalog/index.json'),
    ).rejects.toThrow('HTTP 429');
  } finally {
    globalThis.fetch = previous;
  }
});
