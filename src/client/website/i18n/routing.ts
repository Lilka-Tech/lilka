export type WebsiteLocale = 'en' | 'pt-BR';

export type WebsitePageKind =
  | { page: 'landing'; locale: WebsiteLocale; canonicalBasePath: '/' }
  | { page: 'company'; locale: WebsiteLocale; canonicalBasePath: '/company' }
  | { page: 'security'; locale: WebsiteLocale; canonicalBasePath: '/security' }
  | { page: 'contributors'; locale: WebsiteLocale; canonicalBasePath: '/contributors' }
  | { page: 'papers'; locale: WebsiteLocale; canonicalBasePath: '/papers' }
  | { page: 'paper-detail'; locale: WebsiteLocale; slug: string; canonicalBasePath: string }
  | { page: 'contribute'; locale: 'en'; fromLocale?: WebsiteLocale; isAlias?: boolean; canonicalBasePath: '/contribute' }
  | { page: 'legal'; kind: 'privacy' | 'retention' | 'terms'; locale: 'en'; fromLocale?: WebsiteLocale; canonicalBasePath: string };

const PAPER_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const LEGAL_PAGES = new Set(['/privacy', '/retention', '/terms']);

export function normalizePathname(pathname: string): string {
  const cleaned = pathname.trim() || '/';
  if (cleaned === '/') return '/';
  return cleaned.replace(/\/+$/, '') || '/';
}

export function isBilingualBasePath(basePath: string): boolean {
  if (basePath === '/' || basePath === '/company' || basePath === '/security' || basePath === '/contributors' || basePath === '/papers') {
    return true;
  }
  if (basePath.startsWith('/papers/')) {
    const slug = basePath.slice('/papers/'.length);
    return PAPER_SLUG_PATTERN.test(slug);
  }
  return false;
}

export function localizePath(basePath: string, locale: WebsiteLocale): string {
  const normalized = normalizePathname(basePath);
  if (!isBilingualBasePath(normalized)) {
    return normalized;
  }
  if (locale === 'pt-BR') {
    return normalized === '/' ? '/pt' : `/pt${normalized}`;
  }
  return normalized;
}

export function parseWebsiteRoute(pathname: string): WebsitePageKind {
  const normalized = normalizePathname(pathname);
  const isPt = normalized === '/pt' || normalized.startsWith('/pt/');
  const locale: WebsiteLocale = isPt ? 'pt-BR' : 'en';
  const stripped = isPt ? normalizePathname(normalized.slice(3) || '/') : normalized;

  if (stripped === '/' || stripped === '/lilka') {
    return { page: 'landing', locale, canonicalBasePath: '/' };
  }
  if (stripped === '/company') {
    return { page: 'company', locale, canonicalBasePath: '/company' };
  }
  if (stripped === '/security') {
    return { page: 'security', locale, canonicalBasePath: '/security' };
  }
  if (stripped === '/contributors') {
    return { page: 'contributors', locale, canonicalBasePath: '/contributors' };
  }
  if (stripped === '/papers') {
    return { page: 'papers', locale, canonicalBasePath: '/papers' };
  }
  if (stripped.startsWith('/papers/')) {
    const slug = stripped.slice('/papers/'.length);
    if (PAPER_SLUG_PATTERN.test(slug)) {
      return { page: 'paper-detail', locale, slug, canonicalBasePath: `/papers/${slug}` };
    }
    return { page: 'papers', locale, canonicalBasePath: '/papers' };
  }
  if (stripped === '/contribute' || stripped === '/cla') {
    return {
      page: 'contribute',
      locale: 'en',
      fromLocale: isPt ? 'pt-BR' : undefined,
      isAlias: stripped === '/cla',
      canonicalBasePath: '/contribute',
    };
  }
  if (LEGAL_PAGES.has(stripped)) {
    return {
      page: 'legal',
      kind: stripped.slice(1) as 'privacy' | 'retention' | 'terms',
      locale: 'en',
      fromLocale: isPt ? 'pt-BR' : undefined,
      canonicalBasePath: stripped,
    };
  }

  return { page: 'landing', locale, canonicalBasePath: '/' };
}

export function switchLocalePath(pathname: string, targetLocale: WebsiteLocale, overridePaperSlug?: string): string {
  const route = parseWebsiteRoute(pathname);
  if (route.page === 'paper-detail') {
    const nextSlug = overridePaperSlug ?? route.slug;
    if (overridePaperSlug) {
      return localizePath(`/papers/${nextSlug}`, targetLocale);
    }
    return localizePath('/papers', targetLocale);
  }
  if (route.page === 'legal' || route.page === 'contribute') {
    return route.canonicalBasePath;
  }
  return localizePath(route.canonicalBasePath, targetLocale);
}
