import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { CompanyPage } from './CompanyPage';
import { ContributePage } from './ContributePage';
import { ContributorsPage } from './ContributorsPage';
import { LandingPage } from './LandingPage';
import { LegalPage } from './LegalPage';
import { SecurityPage } from './SecurityPage';
import './landing.css';
import './pages.css';
import { applyPageSeo } from './seo';

export function App() {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/$/, '') || '/';
  useEffect(() => {
    applyPageSeo(path);
  }, [path]);
  if (path === '/company') return <CompanyPage />;
  if (path === '/contribute' || path === '/cla') return <ContributePage />;
  if (path === '/contributors') return <ContributorsPage />;
  if (path === '/security') return <SecurityPage />;
  if (path === '/privacy') return <LegalPage kind="privacy" />;
  if (path === '/retention') return <LegalPage kind="retention" />;
  if (path === '/terms') return <LegalPage kind="terms" />;
  return <LandingPage />;
}
