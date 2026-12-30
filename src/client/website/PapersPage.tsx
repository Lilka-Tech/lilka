import { ArrowRight, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { getSiteCopy } from './copy';
import type { SiteCopy } from './copy/types';
import { localizePath, type WebsiteLocale } from './i18n/routing';
import { fetchPapers, formatPaperDate, type PaperSummary } from './lib/papers-api';
import './lilka-landing.css';
import './papers.css';

function usePapersFeed(apiUrl: string, locale: WebsiteLocale, fallbackError: string) {
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => {
    setReloadToken((count) => count + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    if (reloadToken < 0) return () => controller.abort();

    fetchPapers(apiUrl, locale, controller.signal)
      .then((items) => {
        setPapers(items);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : fallbackError);
        setLoading(false);
      });

    return () => controller.abort();
  }, [apiUrl, locale, fallbackError, reloadToken]);

  return { papers, loading, error, reload };
}

function FeaturedPaperCard({ paper, locale, ui }: { paper: PaperSummary; locale: WebsiteLocale; ui: SiteCopy['papersUi'] }) {
  const href = localizePath(`/papers/${paper.slug}`, locale);
  return (
    <article className="paper-featured-card">
      <div className="paper-featured-main">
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

        <h2 className="paper-featured-title">
          <Link to={href}>{paper.title}</Link>
        </h2>

        <p className="paper-featured-subtitle">{paper.subtitle}</p>

        <ul className="paper-tags" aria-label={paper.title}>
          {paper.tags.map((tag) => (
            <li key={tag} className="paper-tag">
              {tag}
            </li>
          ))}
        </ul>
      </div>

      <div className="paper-featured-aside">
        <div>
          <p className="paper-aside-label">{ui.thesisLabel}</p>
          <p className="paper-aside-summary">{paper.summary}</p>
        </div>

        <Link className="paper-read-cta" to={href}>
          <span>{ui.readFullCta}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function PaperCard({ paper, locale, ui }: { paper: PaperSummary; locale: WebsiteLocale; ui: SiteCopy['papersUi'] }) {
  const href = localizePath(`/papers/${paper.slug}`, locale);
  return (
    <article className="paper-card">
      <div className="paper-meta-row">
        <span className="paper-category-pill">{paper.category}</span>
        {paper.badge ? <span className="paper-status-badge">{paper.badge}</span> : null}
        <span>{formatPaperDate(paper.publishedAt, locale, ui.draftLabel)}</span>
      </div>

      <h3 className="paper-card-title">
        <Link to={href}>{paper.title}</Link>
      </h3>

      <p className="paper-card-summary">{paper.summary}</p>

      <div className="paper-card-footer">
        <span className="papers-count">
          {paper.readingTimeMinutes} {ui.readTimeSuffix}
        </span>
        <Link className="paper-read-cta" to={href}>
          <span>{ui.readCta}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

export function PapersPage({ locale = 'en' }: { locale?: WebsiteLocale }) {
  const { lilkaApiUrl } = getWebsiteConfig();
  const reduced = useReducedMotion();
  const { papersUi: ui } = getSiteCopy(locale);
  const { papers, loading, error, reload } = usePapersFeed(lilkaApiUrl, locale, ui.apiUnavailableBody);
  const [selectedCategory, setSelectedCategory] = useState(ui.allCategories);

  useEffect(() => {
    setSelectedCategory(ui.allCategories);
  }, [ui.allCategories]);

  const categories = useMemo(() => [ui.allCategories, ...new Set(papers.map((paper) => paper.category))], [papers, ui.allCategories]);
  const visiblePapers = useMemo(
    () => (selectedCategory === ui.allCategories ? papers : papers.filter((paper) => paper.category === selectedCategory)),
    [papers, selectedCategory, ui.allCategories],
  );
  const featuredPaper = selectedCategory === ui.allCategories ? (visiblePapers.find((paper) => paper.featured) ?? visiblePapers[0] ?? null) : null;
  const remainingPapers = featuredPaper ? visiblePapers.filter((paper) => paper.slug !== featuredPaper.slug) : visiblePapers;

  return (
    <div className={`site-shell landing lilka-landing papers-page${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale={locale} activeNav="papers" />

      <main className="papers-main">
        <div className="papers-container">
          <section className="papers-hero" aria-labelledby="papers-page-title">
            <p className="lk-eyebrow">
              <span className="lk-eyebrow-dot" aria-hidden="true" />
              <span>{ui.eyebrow}</span>
            </p>
            <h1 id="papers-page-title">{ui.title}</h1>
            <p className="papers-hero-lede">{ui.lede}</p>

            {!loading && !error && papers.length > 0 ? (
              <div className="papers-toolbar">
                <fieldset className="papers-filter-list">
                  <legend className="visually-hidden">{ui.filterLegend}</legend>
                  {categories.map((category) => (
                    <button
                      key={category}
                      type="button"
                      className="papers-filter-btn"
                      aria-pressed={selectedCategory === category}
                      onClick={() => setSelectedCategory(category)}
                    >
                      {category}
                    </button>
                  ))}
                </fieldset>
                <p className="papers-count">
                  {visiblePapers.length} {visiblePapers.length === 1 ? ui.countSingular : ui.countPlural}
                </p>
              </div>
            ) : null}
          </section>

          {loading ? (
            <div className="papers-skeleton-stack" role="status" aria-label={ui.loadingLabel}>
              <div className="papers-skeleton-card" />
              <div className="papers-skeleton-card" />
            </div>
          ) : null}

          {!loading && error ? (
            <section className="papers-state-box" aria-live="polite">
              <h2>{ui.apiUnavailableTitle}</h2>
              <p>
                {ui.apiUnavailableBody} (
                <code>
                  {lilkaApiUrl}/v1/papers?locale={locale}
                </code>
                : {error})
              </p>
              <div>
                <button type="button" className="lk-btn lk-btn--secondary" onClick={reload}>
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{ui.retryButton}</span>
                </button>
              </div>
            </section>
          ) : null}

          {!loading && !error && visiblePapers.length === 0 ? (
            <section className="papers-state-box">
              <h2>{ui.emptyTitle}</h2>
              <p>{ui.emptyBody}</p>
            </section>
          ) : null}

          {!loading && !error && visiblePapers.length > 0 ? (
            <>
              {featuredPaper ? (
                <section className="papers-featured" aria-label={ui.featuredLabel}>
                  <FeaturedPaperCard paper={featuredPaper} locale={locale} ui={ui} />
                </section>
              ) : null}
              {remainingPapers.length > 0 ? (
                <section className="papers-list-section" aria-labelledby="papers-archive-heading">
                  <h2 id="papers-archive-heading" className="papers-section-heading">
                    {featuredPaper ? ui.archiveHeading : `${ui.categoryHeadingPrefix} ${selectedCategory}`}
                  </h2>
                  <div className="papers-grid">
                    {remainingPapers.map((paper) => (
                      <PaperCard key={paper.id} paper={paper} locale={locale} ui={ui} />
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          ) : null}
        </div>
      </main>

      <SiteFooter locale={locale} />
    </div>
  );
}
