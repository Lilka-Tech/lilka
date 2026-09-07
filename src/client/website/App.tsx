import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ContributePage } from './ContributePage';
import { ContributorsPage } from './ContributorsPage';
import { LandingPage } from './LandingPage';
import { LegalPage } from './LegalPage';

const pageTitles: Record<string, string> = {
  '/privacy': 'Política de privacidade',
  '/retention': 'Retenção de dados',
  '/terms': 'Termos de uso',
  '/contribute': 'Acordo de contribuição',
  '/cla': 'Acordo de contribuição',
  '/contributors': 'Colaboradores',
};

export function App() {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/$/, '') || '/';
  useEffect(() => {
    document.title = pageTitles[path] ? `${pageTitles[path]} — Lilka` : 'Lilka — Your agent needs a process';
    document.documentElement.lang = pageTitles[path] ? 'pt-BR' : 'en';
  }, [path]);
  if (path === '/contribute' || path === '/cla') return <ContributePage />;
  if (path === '/contributors') return <ContributorsPage />;
  if (path === '/privacy') return <LegalPage kind="privacy" />;
  if (path === '/retention') return <LegalPage kind="retention" />;
  if (path === '/terms') return <LegalPage kind="terms" />;
  return <LandingPage />;
}
