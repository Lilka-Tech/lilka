import { MARKETPLACE_CATALOG_PATH, MARKETPLACE_REPOSITORY } from '@/server/shared/marketplace/marketplace-repository.constants';

/** Pin official index and signed metadata to one revision; custom catalog URLs retain their contract. */
const revisions = new Map<string, { expires: number; pending: Promise<string> }>();
export async function resolveMarketplaceCatalogRevision(input: string): Promise<string> {
  const url = new URL(input);
  if (url.hostname !== 'raw.githubusercontent.com') return input;
  const repositoryPrefix = `/${MARKETPLACE_REPOSITORY}/`;
  if (!url.pathname.toLowerCase().startsWith(repositoryPrefix.toLowerCase())) return input;
  const remainder = url.pathname.slice(repositoryPrefix.length);
  const separator = remainder.indexOf('/');
  if (separator <= 0) return input;
  const branch = remainder.slice(0, separator);
  const path = remainder.slice(separator + 1);
  const catalogPrefix = `${MARKETPLACE_CATALOG_PATH}/`;
  if (!path.startsWith(catalogPrefix) || !path.endsWith('.json') || path.slice(catalogPrefix.length).includes('/')) return input;
  if (/^[a-f0-9]{40}$/i.test(branch)) return input;
  let cached = revisions.get(branch);
  if (!cached || cached.expires <= Date.now()) {
    const pending = (async () => {
      const response = await fetch(
        `https://api.github.com/repos/${MARKETPLACE_REPOSITORY}/git/ref/heads/${encodeURIComponent(branch)}?refresh=${Math.floor(Date.now() / 10_000)}`,
        { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/vnd.github+json' } },
      );
      if (!response.ok) throw new Error(`Marketplace revision resolution failed: HTTP ${response.status}`);
      const payload = (await response.json()) as { object?: { sha?: string } };
      if (!payload.object?.sha || !/^[a-f0-9]{40}$/i.test(payload.object.sha)) throw new Error('Marketplace revision response is invalid');
      return payload.object.sha;
    })();
    cached = { pending, expires: Date.now() + 10_000 };
    revisions.set(branch, cached);
    pending.catch(() => {
      if (revisions.get(branch)?.pending === pending) revisions.delete(branch);
    });
  }
  return `https://raw.githubusercontent.com/${MARKETPLACE_REPOSITORY}/${await cached.pending}/${path}`;
}
