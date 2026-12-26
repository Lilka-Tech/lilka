import { type ReactElement, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { CompanyPage } from './CompanyPage';
import { ContributePage } from './ContributePage';
import { ContributorsPage } from './ContributorsPage';
import { LandingPage } from './LandingPage';
import { LegalPage } from './LegalPage';
import { PaperDetailPage } from './PaperDetailPage';
import { PapersPage } from './PapersPage';
import { SecurityPage } from './SecurityPage';
import './landing.css';
import './pages.css';
import { applyPageSeo } from './seo';

const STATIC_ROUTE_PAGES: Record<string, () => ReactElement> = {
  '/papers': () => <PapersPage />,
  '/company': () => <CompanyPage />,
  '/contribute': () => <ContributePage />,
  '/cla': () => <ContributePage />,
  '/contributors': () => <ContributorsPage />,
  '/security': () => <SecurityPage />,
  '/privacy': () => <LegalPage kind="privacy" />,
  '/retention': () => <LegalPage kind="retention" />,
  '/terms': () => <LegalPage kind="terms" />,
};

function resolvePaperSlug(path: string): string | null {
  if (!path.startsWith('/papers/')) return null;
  const slug = path.slice('/papers/'.length);
  return slug && !slug.includes('/') ? slug : null;
}

export function App() {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/$/, '') || '/';
  useEffect(() => {
    applyPageSeo(path);
  }, [path]);

  const staticPage = STATIC_ROUTE_PAGES[path];
  if (staticPage) return staticPage();

  const paperSlug = resolvePaperSlug(path);
  if (paperSlug) return <PaperDetailPage slug={paperSlug} />;

  return <LandingPage />;
}
