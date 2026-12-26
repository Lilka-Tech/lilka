import { ArrowRight, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { PapersFooter, PapersHeader } from './components/PapersHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { fetchPapers, formatPaperDate, type PaperSummary } from './lib/papers-api';
import './lilka-landing.css';
import './papers.css';

const ALL_CATEGORIES = 'Todos';

function usePapersFeed(apiUrl: string) {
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

    fetchPapers(apiUrl, controller.signal)
      .then((items) => {
        setPapers(items);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar os papers da API local.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [apiUrl, reloadToken]);

  return { papers, loading, error, reload };
}

function FeaturedPaperCard({ paper }: { paper: PaperSummary }) {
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
            {formatPaperDate(paper.publishedAt)} · {paper.readingTimeMinutes} min de leitura
          </span>
        </div>

        <h2 className="paper-featured-title">
          <Link to={`/papers/${paper.slug}`}>{paper.title}</Link>
        </h2>

        <p className="paper-featured-subtitle">{paper.subtitle}</p>

        <ul className="paper-tags" aria-label="Temas do paper">
          {paper.tags.map((tag) => (
            <li key={tag} className="paper-tag">
              {tag}
            </li>
          ))}
        </ul>
      </div>

      <div className="paper-featured-aside">
        <div>
          <p className="paper-aside-label">Tese central</p>
          <p className="paper-aside-summary">{paper.summary}</p>
        </div>

        <Link className="paper-read-cta" to={`/papers/${paper.slug}`}>
          <span>Ler paper completo</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function PaperCard({ paper }: { paper: PaperSummary }) {
  return (
    <article className="paper-card">
      <div className="paper-meta-row">
        <span className="paper-category-pill">{paper.category}</span>
        {paper.badge ? <span className="paper-status-badge">{paper.badge}</span> : null}
        <span>{formatPaperDate(paper.publishedAt)}</span>
      </div>

      <h3 className="paper-card-title">
        <Link to={`/papers/${paper.slug}`}>{paper.title}</Link>
      </h3>

      <p className="paper-card-summary">{paper.summary}</p>

      <div className="paper-card-footer">
        <span className="papers-count">{paper.readingTimeMinutes} min de leitura</span>
        <Link className="paper-read-cta" to={`/papers/${paper.slug}`}>
          <span>Ler paper</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function PapersToolbar({
  categories,
  selectedCategory,
  visibleCount,
  onSelectCategory,
}: {
  categories: string[];
  selectedCategory: string;
  visibleCount: number;
  onSelectCategory: (category: string) => void;
}) {
  return (
    <div className="papers-toolbar">
      <fieldset className="papers-filter-list">
        <legend className="visually-hidden">Filtrar papers por categoria</legend>
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            className="papers-filter-btn"
            aria-pressed={selectedCategory === category}
            onClick={() => onSelectCategory(category)}
          >
            {category}
          </button>
        ))}
      </fieldset>
      <p className="papers-count">
        {visibleCount} {visibleCount === 1 ? 'publicação' : 'publicações'}
      </p>
    </div>
  );
}

function PapersPublishedSections({ selectedCategory, visiblePapers }: { selectedCategory: string; visiblePapers: PaperSummary[] }) {
  const featuredPaper = selectedCategory === ALL_CATEGORIES ? (visiblePapers.find((paper) => paper.featured) ?? visiblePapers[0] ?? null) : null;
  const remainingPapers = featuredPaper ? visiblePapers.filter((paper) => paper.slug !== featuredPaper.slug) : visiblePapers;

  return (
    <>
      {featuredPaper ? (
        <section className="papers-featured" aria-label="Publicação em destaque">
          <FeaturedPaperCard paper={featuredPaper} />
        </section>
      ) : null}

      {remainingPapers.length > 0 ? (
        <section className="papers-list-section" aria-labelledby="papers-archive-heading">
          <h2 id="papers-archive-heading" className="papers-section-heading">
            {featuredPaper ? 'Outras publicações' : `Publicações em ${selectedCategory}`}
          </h2>
          <div className="papers-grid">
            {remainingPapers.map((paper) => (
              <PaperCard key={paper.id} paper={paper} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

function PapersFeedBody({
  loading,
  error,
  apiUrl,
  selectedCategory,
  visiblePapers,
  onReload,
}: {
  loading: boolean;
  error: string | null;
  apiUrl: string;
  selectedCategory: string;
  visiblePapers: PaperSummary[];
  onReload: () => void;
}) {
  if (loading) {
    return (
      <div className="papers-skeleton-stack" role="status" aria-label="Carregando papers">
        <div className="papers-skeleton-card" />
        <div className="papers-skeleton-card" />
      </div>
    );
  }

  if (error) {
    return (
      <section className="papers-state-box" aria-live="polite">
        <h2>API local de papers indisponível</h2>
        <p>
          Não foi possível buscar os papers em <code>{apiUrl}/v1/papers</code> ({error}). Confirme se a Platform API local está rodando na porta 3001.
        </p>
        <div>
          <button type="button" className="lk-btn lk-btn--secondary" onClick={onReload}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Tentar novamente</span>
          </button>
        </div>
      </section>
    );
  }

  if (visiblePapers.length === 0) {
    return (
      <section className="papers-state-box">
        <h2>Nenhum paper publicado nesta categoria</h2>
        <p>Selecione outra categoria ou publique um novo paper no banco local da Platform API.</p>
      </section>
    );
  }

  return <PapersPublishedSections selectedCategory={selectedCategory} visiblePapers={visiblePapers} />;
}

export function PapersPage() {
  const { lilkaApiUrl } = getWebsiteConfig();
  const reduced = useReducedMotion();
  const { papers, loading, error, reload } = usePapersFeed(lilkaApiUrl);
  const [selectedCategory, setSelectedCategory] = useState(ALL_CATEGORIES);

  const categories = useMemo(() => [ALL_CATEGORIES, ...new Set(papers.map((paper) => paper.category))], [papers]);
  const visiblePapers = useMemo(
    () => (selectedCategory === ALL_CATEGORIES ? papers : papers.filter((paper) => paper.category === selectedCategory)),
    [papers, selectedCategory],
  );
  const showToolbar = !loading && !error && papers.length > 0;

  return (
    <div className={`site-shell landing lilka-landing papers-page${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <PapersHeader active="index" />

      <main className="papers-main">
        <div className="papers-container">
          <section className="papers-hero" aria-labelledby="papers-page-title">
            <p className="lk-eyebrow">
              <span className="lk-eyebrow-dot" aria-hidden="true" />
              <span>Lilka Research · Pesquisa &amp; Ensaios</span>
            </p>
            <h1 id="papers-page-title">Papers</h1>
            <p className="papers-hero-lede">
              Teses técnicas, resultados experimentais e notas de engenharia sobre harnesses de IA, processos versionáveis e o papel das pessoas quando executar
              processo fica fácil.
            </p>
            {showToolbar ? (
              <PapersToolbar
                categories={categories}
                selectedCategory={selectedCategory}
                visibleCount={visiblePapers.length}
                onSelectCategory={setSelectedCategory}
              />
            ) : null}
          </section>

          <PapersFeedBody
            loading={loading}
            error={error}
            apiUrl={lilkaApiUrl}
            selectedCategory={selectedCategory}
            visiblePapers={visiblePapers}
            onReload={reload}
          />
        </div>
      </main>

      <PapersFooter />
    </div>
  );
}
