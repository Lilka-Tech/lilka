export const SITE_ORIGIN = 'https://lilka.tech';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/lilka-lines-current.png`;
export const ORGANIZATION_LOGO = `${SITE_ORIGIN}/images/lilka-icon.png`;
const STRUCTURED_DATA_ID = 'lilka-structured-data';

export type PageSeo = {
  title: string;
  description: string;
  lang: 'en' | 'pt-BR';
  canonicalPath: string;
  noindex?: boolean;
  structuredData?: Record<string, unknown> | Record<string, unknown>[];
};

const COMPANY_TITLE = 'Lilka Tech — Software and AI systems that do the work';
const COMPANY_DESCRIPTION = 'Lilka Tech builds custom software and integrated AI lines that run real work, with human control over critical changes.';
const LILKA_TITLE = 'Lilka | Um sistema vivo para trabalho real';
const LILKA_DESCRIPTION =
  'Transforme agentes em linhas de produção transparentes com Lines & Stations, controle explícito de tools e processos compartilháveis em .agents/ no Git.';
const PAPERS_TITLE = 'Papers | Lilka';
const PAPERS_DESCRIPTION = 'Estudos técnicos, teses de engenharia de harness e ensaios sobre processos, pessoas e trabalho real com IA.';
const PAPER_DETAIL_PATH_PATTERN = /^\/papers\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GITHUB_ORG = 'https://github.com/Lilka-Tech';

const COMPANY_STRUCTURED_DATA: Record<string, unknown>[] = [
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Lilka Tech',
    url: SITE_ORIGIN,
    logo: ORGANIZATION_LOGO,
    sameAs: [GITHUB_ORG],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Lilka Tech',
    url: SITE_ORIGIN,
  },
];

const LILKA_STRUCTURED_DATA: Record<string, unknown>[] = [
  {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Lilka',
    url: SITE_ORIGIN,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'macOS, Windows, Linux',
    description: LILKA_DESCRIPTION,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Lilka Tech',
    url: SITE_ORIGIN,
    logo: ORGANIZATION_LOGO,
    sameAs: [GITHUB_ORG],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Lilka',
    url: SITE_ORIGIN,
  },
];

const pageSeoByPath: Record<string, PageSeo> = {
  '/': {
    title: LILKA_TITLE,
    description: LILKA_DESCRIPTION,
    lang: 'pt-BR',
    canonicalPath: '/',
    structuredData: LILKA_STRUCTURED_DATA,
  },
  '/lilka': {
    title: LILKA_TITLE,
    description: LILKA_DESCRIPTION,
    lang: 'pt-BR',
    canonicalPath: '/lilka',
    structuredData: LILKA_STRUCTURED_DATA,
  },
  '/company': {
    title: COMPANY_TITLE,
    description: COMPANY_DESCRIPTION,
    lang: 'en',
    canonicalPath: '/company',
    structuredData: COMPANY_STRUCTURED_DATA,
  },
  '/security': {
    title: 'Security and trust — Lilka',
    description: 'How Lilka runs locally, what leaves your machine, how per-agent permissions are enforced, and how to report a security issue.',
    lang: 'en',
    canonicalPath: '/security',
  },
  '/privacy': {
    title: 'Privacy policy — Lilka',
    description: 'How Lilka processes personal data on lilka.tech, Lilka Desktop, Lilka Cloud, and the marketplace.',
    lang: 'en',
    canonicalPath: '/privacy',
  },
  '/retention': {
    title: 'Data retention — Lilka',
    description: 'Retention periods, deletion, and storage policies for Lilka data.',
    lang: 'en',
    canonicalPath: '/retention',
  },
  '/terms': {
    title: 'Terms of use — Lilka',
    description: 'Lilka terms of use, Elastic License 2.0, and related legal documents.',
    lang: 'en',
    canonicalPath: '/terms',
  },
  '/contribute': {
    title: 'Contributor agreement — Lilka',
    description: 'Terms for contributing code, documentation, and media to the Lilka project.',
    lang: 'en',
    canonicalPath: '/contribute',
  },
  '/cla': {
    title: 'Contributor agreement — Lilka',
    description: 'Terms for contributing code, documentation, and media to the Lilka project.',
    lang: 'en',
    canonicalPath: '/contribute',
    noindex: true,
  },
  '/contributors': {
    title: 'Contributors — Lilka',
    description: 'Public credits for people who contributed to the Lilka project.',
    lang: 'en',
    canonicalPath: '/contributors',
  },
  '/papers': {
    title: PAPERS_TITLE,
    description: PAPERS_DESCRIPTION,
    lang: 'pt-BR',
    canonicalPath: '/papers',
    noindex: true,
  },
};

export function normalizeWebsitePath(pathname: string) {
  const path = pathname.replace(/\/$/, '') || '/';
  if (path in pageSeoByPath || PAPER_DETAIL_PATH_PATTERN.test(path)) {
    return path;
  }
  return '/';
}

export function getPageSeo(pathname: string): PageSeo {
  const normalized = normalizeWebsitePath(pathname);
  if (normalized in pageSeoByPath) {
    return pageSeoByPath[normalized];
  }
  return {
    title: PAPERS_TITLE,
    description: PAPERS_DESCRIPTION,
    lang: 'pt-BR',
    canonicalPath: normalized,
    noindex: true,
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

function setLink(rel: string, href: string) {
  let element = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!element) {
    element = document.createElement('link');
    element.setAttribute('rel', rel);
    document.head.appendChild(element);
  }
  element.setAttribute('href', href);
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
  const canonicalUrl = `${SITE_ORIGIN}${seo.canonicalPath === '/' ? '' : seo.canonicalPath}`;
  const ogLocale = seo.lang === 'pt-BR' ? 'pt_BR' : 'en_US';

  document.title = seo.title;
  document.documentElement.lang = seo.lang;
  setMeta('description', seo.description);
  setMeta('robots', seo.noindex ? 'noindex, follow' : 'index, follow');
  setMeta('og:title', seo.title, true);
  setMeta('og:description', seo.description, true);
  setMeta('og:url', canonicalUrl, true);
  setMeta('og:image', DEFAULT_OG_IMAGE, true);
  setMeta('og:type', 'website', true);
  setMeta('og:site_name', seo.canonicalPath === '/company' ? 'Lilka Tech' : 'Lilka', true);
  setMeta('og:locale', ogLocale, true);
  setMeta('twitter:card', 'summary_large_image');
  setMeta('twitter:title', seo.title);
  setMeta('twitter:description', seo.description);
  setMeta('twitter:image', DEFAULT_OG_IMAGE);
  setLink('canonical', canonicalUrl);
  setStructuredData(seo.structuredData);
}

export function applyPaperArticleSeo(article: { slug: string; title: string; description: string }) {
  const title = `${article.title} | Papers | Lilka`;
  const canonicalUrl = `${SITE_ORIGIN}/papers/${article.slug}`;

  document.title = title;
  document.documentElement.lang = 'pt-BR';
  setMeta('description', article.description);
  setMeta('robots', 'noindex, follow');
  setMeta('og:title', title, true);
  setMeta('og:description', article.description, true);
  setMeta('og:url', canonicalUrl, true);
  setMeta('og:type', 'article', true);
  setMeta('og:site_name', 'Lilka', true);
  setMeta('og:locale', 'pt_BR', true);
  setMeta('twitter:title', title);
  setMeta('twitter:description', article.description);
  setLink('canonical', canonicalUrl);
}
