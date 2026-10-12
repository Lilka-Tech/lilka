export function workBrowserFaviconFallback(pageUrl: string): string {
  try {
    const hostname = new URL(pageUrl).hostname;
    if (!hostname) return '';
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`;
  } catch {
    return '';
  }
}

export function pickPageFavicon(favicons: string[], pageUrl: string): string | null {
  const candidate = favicons.map((url) => url.trim()).find(Boolean);
  if (!candidate) return null;
  try {
    return new URL(candidate, pageUrl).href;
  } catch {
    return candidate;
  }
}

export function resolveWorkBrowserTabFavicon(pageUrl: string, faviconUrl?: string): string {
  const stored = faviconUrl?.trim();
  if (stored) return stored;
  return workBrowserFaviconFallback(pageUrl);
}
