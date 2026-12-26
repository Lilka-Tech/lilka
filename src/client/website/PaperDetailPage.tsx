import { ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react';
import { isValidElement, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { PaperBenchmarksSection } from './components/PaperBenchmarksSection';
import { PapersFooter, PapersHeader } from './components/PapersHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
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

function usePaperDetail(apiUrl: string, slug: string) {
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
        applyPaperArticleSeo({ slug: loaded.slug, title: loaded.title, description: loaded.summary });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const status = err instanceof PapersApiError ? err.status : 0;
        const message = err instanceof Error ? err.message : 'Não foi possível carregar o paper.';
        setError({ status, message });
        setLoading(false);
      });

    fetchPapers(apiUrl, controller.signal)
      .then((items) => setRelatedPapers(items.filter((candidate) => candidate.slug !== slug)))
      .catch(() => {
        if (!controller.signal.aborted) setRelatedPapers([]);
      });

    return () => controller.abort();
  }, [apiUrl, slug, reloadToken]);

  return { paper, relatedPapers, loading, error, retry };
}

function PaperMarkdownBody({ markdown }: { markdown: string }) {
  const usedIds = new Map<string, number>();

  const nextHeadingId = (children: ReactNode): string => {
    const base = slugifyHeading(extractTextContent(children)) || 'secao';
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
          <section aria-label="Tabela comparativa" className="paper-table-wrap">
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

function PaperToc({ items }: { items: PaperHeading[] }) {
  if (items.length === 0) return null;
  return (
    <nav className="paper-toc" aria-label="Sumário do paper">
      <p className="paper-toc-title">Sumário</p>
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

function PaperErrorState({ error, slug, apiUrl, onRetry }: { error: PaperLoadError; slug: string; apiUrl: string; onRetry: () => void }) {
  const isNotFound = error.status === 404;
  return (
    <section className="papers-state-box" aria-live="polite">
      <h2>{isNotFound ? 'Paper não encontrado' : 'Erro ao carregar paper'}</h2>
      <p>
        {isNotFound ? `Não encontramos um paper publicado com o slug "${slug}".` : `Não foi possível consultar ${apiUrl}/v1/papers/${slug} (${error.message}).`}
      </p>
      <div className="lk-nav-actions">
        <Link className="lk-btn lk-btn--secondary" to="/papers">
          <span>Ver todos os papers</span>
        </Link>
        {!isNotFound ? (
          <button type="button" className="lk-btn lk-btn--ghost" onClick={onRetry}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Tentar novamente</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}

function PaperArticleView({ paper, tocItems }: { paper: PaperDetail; tocItems: PaperHeading[] }) {
  return (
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
            {formatPaperDate(paper.publishedAt)} · {paper.readingTimeMinutes} min de leitura
          </span>
        </div>

        <h1>{paper.title}</h1>
        <p className="paper-article-subtitle">{paper.subtitle}</p>

        <div className="paper-authors-row">
          <span>Por {paper.authors.join(' · ')}</span>
        </div>

        <ul className="paper-tags" aria-label="Temas do paper">
          {paper.tags.map((tag) => (
            <li key={tag} className="paper-tag">
              {tag}
            </li>
          ))}
        </ul>
      </header>

      <aside className="paper-thesis-callout" aria-label="Tese central">
        <p className="paper-thesis-label">Tese central</p>
        <p>{paper.summary}</p>
      </aside>

      <div className="paper-reader-grid">
        <div className="paper-prose">
          <PaperMarkdownBody markdown={paper.bodyMarkdown} />
        </div>
        <PaperToc items={tocItems} />
      </div>

      {paper.benchmarks ? <PaperBenchmarksSection benchmarks={paper.benchmarks} /> : null}
    </article>
  );
}

function PaperRelatedSection({ papers }: { papers: PaperSummary[] }) {
  if (papers.length === 0) return null;
  return (
    <section className="paper-related-section" aria-labelledby="paper-related-heading">
      <h2 id="paper-related-heading" className="papers-section-heading">
        Continuar lendo
      </h2>
      <div className="papers-grid">
        {papers.map((item) => (
          <article key={item.id} className="paper-card">
            <div className="paper-meta-row">
              <span className="paper-category-pill">{item.category}</span>
              <span>{formatPaperDate(item.publishedAt)}</span>
            </div>
            <h3 className="paper-card-title">
              <Link to={`/papers/${item.slug}`}>{item.title}</Link>
            </h3>
            <p className="paper-card-summary">{item.summary}</p>
            <div className="paper-card-footer">
              <span className="papers-count">{item.readingTimeMinutes} min de leitura</span>
              <Link className="paper-read-cta" to={`/papers/${item.slug}`}>
                <span>Ler paper</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function PaperDetailPage({ slug }: { slug: string }) {
  const { lilkaApiUrl } = getWebsiteConfig();
  const reduced = useReducedMotion();
  const { paper, relatedPapers, loading, error, retry } = usePaperDetail(lilkaApiUrl, slug);

  const tocItems = useMemo(() => {
    if (!paper) return [];
    const headings = extractMarkdownHeadings(paper.bodyMarkdown);
    if (paper.benchmarks) headings.push({ id: 'benchmarks', level: 2, text: 'Benchmarks' });
    return headings;
  }, [paper]);

  return (
    <div className={`site-shell landing lilka-landing papers-page${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <PapersHeader active="detail" />

      <main className="papers-main">
        <div className="papers-container">
          <Link className="paper-back-link" to="/papers">
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Voltar para Papers</span>
          </Link>

          {loading ? (
            <div className="papers-skeleton-stack" role="status" aria-label="Carregando paper">
              <div className="papers-skeleton-card" />
              <div className="papers-skeleton-card" />
            </div>
          ) : null}

          {!loading && error ? <PaperErrorState error={error} slug={slug} apiUrl={lilkaApiUrl} onRetry={retry} /> : null}
          {!loading && !error && paper ? <PaperArticleView paper={paper} tocItems={tocItems} /> : null}
          {!loading ? <PaperRelatedSection papers={relatedPapers} /> : null}
        </div>
      </main>

      <PapersFooter />
    </div>
  );
}
