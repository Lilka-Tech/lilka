import { localizePath, normalizePathname, parseWebsiteRoute, type WebsiteLocale } from './i18n/routing';

export const SITE_ORIGIN = 'https://lilka.tech';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/lilka-lines-current.png`;
const STRUCTURED_DATA_ID = 'lilka-structured-data';
const GITHUB_ORG = 'https://github.com/Lilka-Tech';

export type HreflangAlternate = {
  hreflang: 'en' | 'pt-BR' | 'x-default';
  href: string;
};

export type PageSeo = {
  title: string;
  description: string;
  lang: WebsiteLocale;
  canonicalPath: string;
  siteName: 'Lilka' | 'Lilka Tech';
  noindex?: boolean;
  alternates?: HreflangAlternate[];
  structuredData?: Record<string, unknown> | Record<string, unknown>[];
};

const LANDING_SEO: Record<WebsiteLocale, { title: string; description: string }> = {
  en: {
    title: 'Lilka | Transparent AI workspace with process as rules',
    description:
      'Local-first agentic workspace with zero hidden magic. Inspect every layer, enforce process as rules with Lines and Stations, and version your harness in Git.',
  },
  'pt-BR': {
    title: 'Lilka | Workspace agêntico transparente com processo como regra',
    description:
      'Workspace agêntico local-first sem mágica escondida. Inspecione cada camada, transforme processo em regra com Lines e Stations e versione seu harness no Git.',
  },
};

const COMPANY_SEO: Record<WebsiteLocale, { title: string; description: string }> = {
  en: {
    title: 'Lilka Tech | Transparent agentic software',
    description: 'Lilka Tech builds Lilka, a local-first workspace for inspectable AI engineering with explicit rules, permissions, and human gates.',
  },
  'pt-BR': {
    title: 'Lilka Tech | Software agêntico transparente',
    description: 'A Lilka Tech constrói o Lilka, um workspace local-first para engenharia com IA inspecionável, regras explícitas e aprovação humana.',
  },
};

const SECURITY_SEO: Record<WebsiteLocale, { title: string; description: string }> = {
  en: {
    title: 'Security and trust | Lilka',
    description: 'How Lilka runs locally, what leaves your machine, how per-station permissions and vaults work, and how to report a vulnerability.',
  },
  'pt-BR': {
    title: 'Segurança e confiança | Lilka',
    description: 'Como o Lilka roda localmente, o que sai da sua máquina, como permissões por station e cofres funcionam e como reportar uma vulnerabilidade.',
  },
};

const CONTRIBUTORS_SEO: Record<WebsiteLocale, { title: string; description: string }> = {
  en: {
    title: 'Contributors | Lilka',
    description: 'Public credits for people who contributed to Lilka.',
  },
  'pt-BR': {
    title: 'Contribuidores | Lilka',
    description: 'Créditos públicos das pessoas que contribuíram para o Lilka.',
  },
};

const PAPERS_SEO: Record<WebsiteLocale, { title: string; description: string }> = {
  en: {
    title: 'Papers | Lilka',
    description: 'Working papers, theses on harness engineering, and notes on process and people in AI-assisted work.',
  },
  'pt-BR': {
    title: 'Papers | Lilka',
    description: 'Working papers, teses de engenharia de harness e ensaios sobre processos e pessoas no trabalho com IA.',
  },
};

function absoluteUrl(path: string): string {
  return path === '/' ? SITE_ORIGIN : `${SITE_ORIGIN}${path}`;
}

function buildBilingualAlternates(basePath: string): HreflangAlternate[] {
  const enUrl = absoluteUrl(localizePath(basePath, 'en'));
  const ptUrl = absoluteUrl(localizePath(basePath, 'pt-BR'));
  return [
    { hreflang: 'en', href: enUrl },
    { hreflang: 'pt-BR', href: ptUrl },
    { hreflang: 'x-default', href: enUrl },
  ];
}

function buildCompanyStructuredData(url: string): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Lilka Tech',
      url: SITE_ORIGIN,
      logo: DEFAULT_OG_IMAGE,
      sameAs: [GITHUB_ORG],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Lilka Tech',
      url,
    },
  ];
}

function buildLandingStructuredData(description: string, url: string): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Lilka',
      url,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'macOS, Windows, Linux',
      softwareVersion: '0.2.0',
      description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Lilka Tech',
      url: SITE_ORIGIN,
      logo: DEFAULT_OG_IMAGE,
      sameAs: [GITHUB_ORG],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Lilka',
      url,
    },
  ];
}

export function normalizeWebsitePath(pathname: string): string {
  const route = parseWebsiteRoute(pathname);
  if (route.page === 'contribute' && route.isAlias) return '/cla';
  if (route.page === 'legal' || route.page === 'contribute') return route.canonicalBasePath;
  return localizePath(route.canonicalBasePath, route.locale);
}

export function getPageSeo(pathname: string): PageSeo {
  const normalized = normalizePathname(pathname);
  const route = parseWebsiteRoute(normalized);

  if (route.page === 'landing') {
    const copy = LANDING_SEO[route.locale];
    const canonicalPath = localizePath('/', route.locale);
    return {
      title: copy.title,
      description: copy.description,
      lang: route.locale,
      canonicalPath,
      siteName: 'Lilka',
      alternates: buildBilingualAlternates('/'),
      structuredData: buildLandingStructuredData(copy.description, absoluteUrl(canonicalPath)),
    };
  }

  if (route.page === 'company') {
    const copy = COMPANY_SEO[route.locale];
    const canonicalPath = localizePath('/company', route.locale);
    return {
      title: copy.title,
      description: copy.description,
      lang: route.locale,
      canonicalPath,
      siteName: 'Lilka Tech',
      alternates: buildBilingualAlternates('/company'),
      structuredData: buildCompanyStructuredData(absoluteUrl(canonicalPath)),
    };
  }

  if (route.page === 'security') {
    const copy = SECURITY_SEO[route.locale];
    return {
      title: copy.title,
      description: copy.description,
      lang: route.locale,
      canonicalPath: localizePath('/security', route.locale),
      siteName: 'Lilka',
      alternates: buildBilingualAlternates('/security'),
    };
  }

  if (route.page === 'contributors') {
    const copy = CONTRIBUTORS_SEO[route.locale];
    return {
      title: copy.title,
      description: copy.description,
      lang: route.locale,
      canonicalPath: localizePath('/contributors', route.locale),
      siteName: 'Lilka',
      alternates: buildBilingualAlternates('/contributors'),
    };
  }

  if (route.page === 'papers' || route.page === 'paper-detail') {
    const copy = PAPERS_SEO[route.locale];
    const canonicalPath = localizePath(route.canonicalBasePath, route.locale);
    return {
      title: copy.title,
      description: copy.description,
      lang: route.locale,
      canonicalPath,
      siteName: 'Lilka',
      noindex: true,
      alternates: route.page === 'papers' ? buildBilingualAlternates('/papers') : undefined,
    };
  }

  if (route.page === 'contribute') {
    return {
      title: 'Contributor agreement | Lilka',
      description: 'Terms for contributing code, documentation, and media to the Lilka project.',
      lang: 'en',
      canonicalPath: '/contribute',
      siteName: 'Lilka',
      noindex: route.isAlias ? true : undefined,
    };
  }

  if (route.kind === 'privacy') {
    return {
      title: 'Privacy policy | Lilka',
      description: 'How Lilka processes personal data on lilka.tech, Lilka Desktop, Lilka Cloud, and the marketplace.',
      lang: 'en',
      canonicalPath: '/privacy',
      siteName: 'Lilka',
    };
  }

  if (route.kind === 'retention') {
    return {
      title: 'Data retention | Lilka',
      description: 'Retention periods, deletion, and storage policies for Lilka data.',
      lang: 'en',
      canonicalPath: '/retention',
      siteName: 'Lilka',
    };
  }

  return {
    title: 'Terms of use | Lilka',
    description: 'Lilka terms of use, Elastic License 2.0, and related legal documents.',
    lang: 'en',
    canonicalPath: '/terms',
    siteName: 'Lilka',
  };
}

function setMeta(name: string, content: string, property = false) {
  const attr = property ? 'property' : 'name';
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attr, name);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

function removeMeta(name: string, property = false) {
  const attr = property ? 'property' : 'name';
  document.head.querySelector(`meta[${attr}="${name}"]`)?.remove();
}

function setLink(rel: string, href: string) {
  let element = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!element) {
    element = document.createElement('link');
    element.setAttribute('rel', rel);
    document.head.appendChild(element);
  }
  element.setAttribute('href', href);
}

function setHreflangLinks(alternates?: HreflangAlternate[]) {
  for (const existing of document.head.querySelectorAll('link[rel="alternate"][hreflang]')) {
    existing.remove();
  }
  if (!alternates?.length) return;
  for (const alt of alternates) {
    const link = document.createElement('link');
    link.setAttribute('rel', 'alternate');
    link.setAttribute('hreflang', alt.hreflang);
    link.setAttribute('href', alt.href);
    document.head.appendChild(link);
  }
}

function setStructuredData(data?: PageSeo['structuredData']) {
  const existing = document.getElementById(STRUCTURED_DATA_ID) as HTMLScriptElement | null;
  if (!data) {
    existing?.remove();
    return;
  }

  const script = existing ?? document.createElement('script');
  script.id = STRUCTURED_DATA_ID;
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(data);
  if (!existing) document.head.appendChild(script);
}

export function applyPageSeo(pathname: string) {
  const seo = getPageSeo(pathname);
  const canonicalUrl = absoluteUrl(seo.canonicalPath);
  const ogLocale = seo.lang === 'pt-BR' ? 'pt_BR' : 'en_US';
  const alternateOgLocale = seo.alternates ? (seo.lang === 'pt-BR' ? 'en_US' : 'pt_BR') : null;

  document.title = seo.title;
  document.documentElement.lang = seo.lang;
  setMeta('description', seo.description);
  setMeta('robots', seo.noindex ? 'noindex, follow' : 'index, follow');
  setMeta('og:title', seo.title, true);
  setMeta('og:description', seo.description, true);
  setMeta('og:url', canonicalUrl, true);
  setMeta('og:image', DEFAULT_OG_IMAGE, true);
  setMeta('og:type', 'website', true);
  setMeta('og:site_name', seo.siteName, true);
  setMeta('og:locale', ogLocale, true);
  if (alternateOgLocale) setMeta('og:locale:alternate', alternateOgLocale, true);
  else removeMeta('og:locale:alternate', true);
  setMeta('twitter:card', 'summary_large_image');
  setMeta('twitter:title', seo.title);
  setMeta('twitter:description', seo.description);
  setMeta('twitter:image', DEFAULT_OG_IMAGE);
  setLink('canonical', canonicalUrl);
  setHreflangLinks(seo.alternates);
  setStructuredData(seo.structuredData);
}

export function applyPaperArticleSeo(article: {
  slug: string;
  title: string;
  description: string;
  locale: WebsiteLocale;
  alternateLocales?: Array<{ locale: WebsiteLocale; slug: string }>;
}) {
  const title = `${article.title} | Papers | Lilka`;
  const canonicalPath = localizePath(`/papers/${article.slug}`, article.locale);
  const canonicalUrl = absoluteUrl(canonicalPath);
  const ogLocale = article.locale === 'pt-BR' ? 'pt_BR' : 'en_US';
  const alternates: HreflangAlternate[] = [
    { hreflang: article.locale, href: canonicalUrl },
    ...(article.alternateLocales ?? []).map((item) => ({
      hreflang: item.locale,
      href: absoluteUrl(localizePath(`/papers/${item.slug}`, item.locale)),
    })),
  ];
  const enAlt = alternates.find((item) => item.hreflang === 'en');
  if (enAlt && alternates.length > 1) {
    alternates.push({ hreflang: 'x-default', href: enAlt.href });
  }

  document.title = title;
  document.documentElement.lang = article.locale;
  setMeta('description', article.description);
  setMeta('robots', 'noindex, follow');
  setMeta('og:title', title, true);
  setMeta('og:description', article.description, true);
  setMeta('og:url', canonicalUrl, true);
  setMeta('og:type', 'article', true);
  setMeta('og:site_name', 'Lilka', true);
  setMeta('og:locale', ogLocale, true);
  setMeta('twitter:title', title);
  setMeta('twitter:description', article.description);
  setLink('canonical', canonicalUrl);
  setHreflangLinks(alternates.length > 1 ? alternates : undefined);
  setStructuredData(undefined);
}
