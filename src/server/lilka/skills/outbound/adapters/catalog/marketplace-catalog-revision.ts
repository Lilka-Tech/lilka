/** Pin official index and signed metadata to one revision; custom catalog URLs retain their contract. */
const revisions = new Map<string, { expires: number; pending: Promise<string> }>();
export async function resolveMarketplaceCatalogRevision(input: string): Promise<string> {
  const url = new URL(input);
  const match = url.pathname.match(/^\/Lilka-Tech\/lilka-marketplace\/([^/]+)\/(catalog\/[^/]+\.json)$/i);
  if (url.hostname !== 'raw.githubusercontent.com' || !match || /^[a-f0-9]{40}$/i.test(match[1])) return input;
  const branch = match[1];
  let cached = revisions.get(branch);
  if (!cached || cached.expires <= Date.now()) {
    const pending = (async () => {
      const response = await fetch(
        `https://api.github.com/repos/Lilka-Tech/lilka-marketplace/git/ref/heads/${encodeURIComponent(branch)}?refresh=${Math.floor(Date.now() / 10_000)}`,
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
  return `https://raw.githubusercontent.com/Lilka-Tech/lilka-marketplace/${await cached.pending}/${match[2]}`;
}
