export const SITE_ORIGIN = 'https://lilka.tech';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/assets/motion/section-01-hero.png`;
const STRUCTURED_DATA_ID = 'lilka-structured-data';

export type PageSeo = {
  title: string;
  description: string;
  lang: 'en' | 'pt-BR';
  canonicalPath: string;
  noindex?: boolean;
  structuredData?: Record<string, unknown> | Record<string, unknown>[];
};

const HOME_STRUCTURED_DATA: Record<string, unknown>[] = [
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Lilka',
    url: SITE_ORIGIN,
    logo: DEFAULT_OG_IMAGE,
    sameAs: ['https://github.com/Lilka-Tech/lilka'],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Lilka',
    url: SITE_ORIGIN,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'macOS, Windows',
    description: 'Lilka lets you design the exact steps your AI takes — and watch every single one of them happen.',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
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
    title: 'Lilka — Your agent needs a process',
    description: 'Lilka lets you design the exact steps your AI takes — and watch every single one of them happen.',
    lang: 'en',
    canonicalPath: '/',
    structuredData: HOME_STRUCTURED_DATA,
  },
  '/privacy': {
    title: 'Política de privacidade — Lilka',
    description: 'Como o Lilka trata dados pessoais no site lilka.tech, no Lilka Desktop, no Lilka Cloud e no marketplace.',
    lang: 'pt-BR',
    canonicalPath: '/privacy',
  },
  '/retention': {
    title: 'Retenção de dados — Lilka',
    description: 'Prazos de retenção, exclusão e políticas de armazenamento de dados no Lilka.',
    lang: 'pt-BR',
    canonicalPath: '/retention',
  },
  '/terms': {
    title: 'Termos de uso — Lilka',
    description: 'Termos de uso do Lilka, licenciamento Elastic License 2.0 e documentos relacionados.',
    lang: 'pt-BR',
    canonicalPath: '/terms',
  },
  '/contribute': {
    title: 'Acordo de contribuição — Lilka',
    description: 'Termos para contribuir com código, documentação e mídia ao projeto Lilka.',
    lang: 'pt-BR',
    canonicalPath: '/contribute',
  },
  '/cla': {
    title: 'Acordo de contribuição — Lilka',
    description: 'Termos para contribuir com código, documentação e mídia ao projeto Lilka.',
    lang: 'pt-BR',
    canonicalPath: '/contribute',
    noindex: true,
  },
  '/contributors': {
    title: 'Colaboradores — Lilka',
    description: 'Créditos públicos das pessoas que contribuíram com o projeto Lilka.',
    lang: 'pt-BR',
    canonicalPath: '/contributors',
  },
};

export function normalizeWebsitePath(pathname: string) {
  const path = pathname.replace(/\/$/, '') || '/';
  return path in pageSeoByPath ? path : '/';
}

export function getPageSeo(pathname: string): PageSeo {
  return pageSeoByPath[normalizeWebsitePath(pathname)];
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
  const existing = document.getElementById(STRUCTURED_DATA_ID);
  if (!data) {
    existing?.remove();
    return;
  }

  const script = existing ?? document.createElement('script');
  script.id = STRUCTURED_DATA_ID;
  script.type = 'application/ld+json';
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
  setMeta('og:site_name', 'Lilka', true);
  setMeta('og:locale', ogLocale, true);
  setMeta('twitter:card', 'summary_large_image');
  setMeta('twitter:title', seo.title);
  setMeta('twitter:description', seo.description);
  setMeta('twitter:image', DEFAULT_OG_IMAGE);
  setLink('canonical', canonicalUrl);
  setStructuredData(seo.structuredData);
}
