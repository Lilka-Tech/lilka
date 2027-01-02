import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { CompanyPage } from './CompanyPage';
import { ContributePage } from './ContributePage';
import { ContributorsPage } from './ContributorsPage';
import { parseWebsiteRoute } from './i18n/routing';
import { LandingPage } from './LandingPage';
import { LegalPage } from './LegalPage';
import { PaperDetailPage } from './PaperDetailPage';
import { PapersPage } from './PapersPage';
import { SecurityPage } from './SecurityPage';
import './pages.css';
import { applyPageSeo } from './seo';

export function App() {
  const { pathname } = useLocation();
  const route = parseWebsiteRoute(pathname);

  useEffect(() => {
    if (route.page !== 'paper-detail') {
      applyPageSeo(pathname);
    }
  }, [pathname, route.page]);

  switch (route.page) {
    case 'company':
      return <CompanyPage locale={route.locale} />;
    case 'security':
      return <SecurityPage locale={route.locale} />;
    case 'contributors':
      return <ContributorsPage locale={route.locale} />;
    case 'papers':
      return <PapersPage locale={route.locale} />;
    case 'paper-detail':
      return <PaperDetailPage slug={route.slug} locale={route.locale} />;
    case 'contribute':
      return <ContributePage fromLocale={route.fromLocale} />;
    case 'legal':
      return <LegalPage kind={route.kind} fromLocale={route.fromLocale} />;
    default:
      return <LandingPage locale={route.locale} />;
  }
}
