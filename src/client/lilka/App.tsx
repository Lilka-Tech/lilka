import { GoogleOAuthProvider } from '@react-oauth/google';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { AppShell } from './layouts/AppShell';
import { env } from './lib/env';
import { TRPCProvider } from './service';

function AppProviders() {
  const Router = window.location.protocol === 'file:' ? HashRouter : BrowserRouter;
  return (
    <TRPCProvider>
      <AuthProvider>
        <Router>
          <AppShell />
        </Router>
      </AuthProvider>
    </TRPCProvider>
  );
}

export function App() {
  const googleClientId = env.VITE_GOOGLE_CLIENT_ID;

  return (
    <GlobalErrorBoundary>
      {googleClientId ? (
        <GoogleOAuthProvider clientId={googleClientId}>
          <AppProviders />
        </GoogleOAuthProvider>
      ) : (
        <AppProviders />
      )}
    </GlobalErrorBoundary>
  );
}
