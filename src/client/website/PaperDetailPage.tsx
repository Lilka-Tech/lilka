import { ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react';
import { isValidElement, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { PaperBenchmarksSection } from './components/PaperBenchmarksSection';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { getSiteCopy } from './copy';
import type { SiteCopy } from './copy/types';
import { localizePath, type WebsiteLocale } from './i18n/routing';
import { extractMarkdownHeadings, type PaperHeading, slugifyHeading } from './lib/paper-markdown';
import { fetchPaperBySlug, fetchPapers, formatPaperDate, type PaperDetail, type PaperSummary, PapersApiError } from './lib/papers-api';
import { applyPaperArticleSeo } from './seo';
import './lilka-landing.css';
import './papers.css';

interface PaperLoadError {
  status: number;
  message: string;
}

function extractTextContent(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextContent).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return '';
}

function usePaperDetail(apiUrl: string, slug: string, locale: WebsiteLocale) {
  const [paper, setPaper] = useState<PaperDetail | null>(null);
  const [relatedPapers, setRelatedPapers] = useState<PaperSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<PaperLoadError | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const retry = useCallback(() => {
    setReloadToken((count) => count + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setPaper(null);

    if (reloadToken < 0) return () => controller.abort();

    fetchPaperBySlug(apiUrl, slug, controller.signal)
      .then((loaded) => {
        setPaper(loaded);
        setLoading(false);
        applyPaperArticleSeo({
          slug: loaded.slug,
          title: loaded.title,
          description: loaded.summary,
          locale: loaded.locale ?? locale,
          alternateLocales: loaded.alternateLocales,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const status = err instanceof PapersApiError ? err.status : 0;
        const message = err instanceof Error ? err.message : 'Request failed';
        setError({ status, message });
        setLoading(false);
      });

    fetchPapers(apiUrl, locale, controller.signal)
      .then((items) => setRelatedPapers(items.filter((candidate) => candidate.slug !== slug)))
      .catch(() => {
        if (!controller.signal.aborted) setRelatedPapers([]);
      });

    return () => controller.abort();
  }, [apiUrl, slug, locale, reloadToken]);

  return { paper, relatedPapers, loading, error, retry };
}

function PaperMarkdownBody({ markdown }: { markdown: string }) {
  const usedIds = new Map<string, number>();

  const nextHeadingId = (children: ReactNode): string => {
    const base = slugifyHeading(extractTextContent(children)) || 'section';
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h2: ({ children }) => <h2 id={nextHeadingId(children)}>{children}</h2>,
        h3: ({ children }) => <h3 id={nextHeadingId(children)}>{children}</h3>,
        table: ({ children }) => (
          <section aria-label="Comparison table" className="paper-table-wrap">
            <table className="paper-table">{children}</table>
          </section>
        ),
        a: ({ href, children }) => (
          <a href={href} rel={href?.startsWith('http') ? 'noreferrer' : undefined}>
            {children}
          </a>
        ),
      }}
    >
      {markdown}
    </ReactMarkdown>
  );
}

function PaperToc({ items, label }: { items: PaperHeading[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <nav className="paper-toc" aria-label={label}>
      <p className="paper-toc-title">{label}</p>
      <ol className="paper-toc-list">
        {items.map((item) => (
          <li key={item.id}>
            <a className={`paper-toc-link${item.level === 3 ? ' paper-toc-link--sub' : ''}`} href={`#${item.id}`}>
              {item.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function PaperErrorState({
  error,
  slug,
  apiUrl,
  locale,
  ui,
  onRetry,
}: {
  error: PaperLoadError;
  slug: string;
  apiUrl: string;
  locale: WebsiteLocale;
  ui: SiteCopy['papersUi'];
  onRetry: () => void;
}) {
  const isNotFound = error.status === 404;
  return (
    <section className="papers-state-box" aria-live="polite">
      <h2>{isNotFound ? ui.notFoundTitle : ui.errorTitle}</h2>
      <p>{isNotFound ? `${ui.notFoundBodyPrefix} "${slug}".` : `${ui.errorBodyPrefix} ${apiUrl}/v1/papers/${slug} (${error.message}).`}</p>
      <div className="lk-nav-actions">
        <Link className="lk-btn lk-btn--secondary" to={localizePath('/papers', locale)}>
          <span>{ui.allPapersButton}</span>
        </Link>
        {!isNotFound ? (
          <button type="button" className="lk-btn lk-btn--ghost" onClick={onRetry}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>{ui.retryButton}</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}

export function PaperDetailPage({ slug, locale = 'en' }: { slug: string; locale?: WebsiteLocale }) {
  const { lilkaApiUrl } = getWebsiteConfig();
  const reduced = useReducedMotion();
  const { papersUi: ui } = getSiteCopy(locale);
  const { paper, relatedPapers, loading, error, retry } = usePaperDetail(lilkaApiUrl, slug, locale);

  const tocItems = useMemo(() => {
    if (!paper) return [];
    const headings = extractMarkdownHeadings(paper.bodyMarkdown);
    if (paper.benchmarks) headings.push({ id: 'benchmarks', level: 2, text: 'Benchmarks' });
    return headings;
  }, [paper]);

  const targetLocale: WebsiteLocale = locale === 'pt-BR' ? 'en' : 'pt-BR';
  const alternate = paper?.alternateLocales?.find((item) => item.locale === targetLocale);

  return (
    <div className={`site-shell landing lilka-landing papers-page${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale={locale} activeNav="papers" overridePaperAlternate={alternate} />

      <main className="papers-main">
        <div className="papers-container">
          <Link className="paper-back-link" to={localizePath('/papers', locale)}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{ui.backLink}</span>
          </Link>

          {loading ? (
            <div className="papers-skeleton-stack" role="status" aria-label={ui.loadingLabel}>
              <div className="papers-skeleton-card" />
              <div className="papers-skeleton-card" />
            </div>
          ) : null}

          {!loading && error ? <PaperErrorState error={error} slug={slug} apiUrl={lilkaApiUrl} locale={locale} ui={ui} onRetry={retry} /> : null}

          {!loading && !error && paper ? (
            <article>
              <header className="paper-article-header">
                <div className="paper-meta-row">
                  <span className="paper-category-pill">{paper.category}</span>
                  {paper.badge ? (
                    <span className="paper-status-badge">
                      <span className="paper-status-dot" aria-hidden="true" />
                      <span>{paper.badge}</span>
                    </span>
                  ) : null}
                  <span>
                    {formatPaperDate(paper.publishedAt, locale, ui.draftLabel)} · {paper.readingTimeMinutes} {ui.readTimeSuffix}
                  </span>
                </div>

                <h1>{paper.title}</h1>
                <p className="paper-article-subtitle">{paper.subtitle}</p>

                <div className="paper-authors-row">
                  <span>
                    {ui.byPrefix} {paper.authors.join(' · ')}
                  </span>
                </div>

                <ul className="paper-tags" aria-label={paper.title}>
                  {paper.tags.map((tag) => (
                    <li key={tag} className="paper-tag">
                      {tag}
                    </li>
                  ))}
                </ul>
              </header>

              <aside className="paper-thesis-callout" aria-label={ui.thesisLabel}>
                <p className="paper-thesis-label">{ui.thesisLabel}</p>
                <p>{paper.summary}</p>
              </aside>

              <div className="paper-reader-grid">
                <div className="paper-prose">
                  <PaperMarkdownBody markdown={paper.bodyMarkdown} />
                </div>
                <PaperToc items={tocItems} label={ui.tocLabel} />
              </div>

              {paper.benchmarks ? <PaperBenchmarksSection benchmarks={paper.benchmarks} locale={locale} ui={ui} /> : null}
            </article>
          ) : null}

          {!loading && relatedPapers.length > 0 ? (
            <section className="paper-related-section" aria-labelledby="paper-related-heading">
              <h2 id="paper-related-heading" className="papers-section-heading">
                {ui.relatedHeading}
              </h2>
              <div className="papers-grid">
                {relatedPapers.map((item) => (
                  <article key={item.id} className="paper-card">
                    <div className="paper-meta-row">
                      <span className="paper-category-pill">{item.category}</span>
                      <span>{formatPaperDate(item.publishedAt, locale, ui.draftLabel)}</span>
                    </div>
                    <h3 className="paper-card-title">
                      <Link to={localizePath(`/papers/${item.slug}`, locale)}>{item.title}</Link>
                    </h3>
                    <p className="paper-card-summary">{item.summary}</p>
                    <div className="paper-card-footer">
                      <span className="papers-count">
                        {item.readingTimeMinutes} {ui.readTimeSuffix}
                      </span>
                      <Link className="paper-read-cta" to={localizePath(`/papers/${item.slug}`, locale)}>
                        <span>{ui.readCta}</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </main>

      <SiteFooter locale={locale} />
    </div>
  );
}
