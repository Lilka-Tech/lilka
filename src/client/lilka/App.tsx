import { GoogleOAuthProvider } from '@react-oauth/google';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ConversationPresentationProvider } from './contexts/ConversationPresentationContext';
import { ConversationReadabilityProvider } from './contexts/ConversationReadabilityContext';
import { AppShell } from './layouts/AppShell';
import { env } from './lib/env';
import { TRPCProvider } from './service';

function PersonalPresentation({ children }: { children: import('react').ReactNode }) {
  const { user } = useAuth();
  const principal = user ? ('sub' in user ? user.sub : `mock:${user.email.toLowerCase()}`) : 'offline';
  return (
    <ConversationPresentationProvider principal={principal}>
      <ConversationReadabilityProvider principal={principal}>{children}</ConversationReadabilityProvider>
    </ConversationPresentationProvider>
  );
}

function AppProviders() {
  const Router = window.location.protocol === 'file:' ? HashRouter : BrowserRouter;
  return (
    <TRPCProvider>
      <AuthProvider>
        <PersonalPresentation>
          <Router>
            <AppShell />
          </Router>
        </PersonalPresentation>
      </AuthProvider>
    </TRPCProvider>
  );
}

export function App() {
  const googleClientId = env.VITE_GOOGLE_CLIENT_ID?.trim() || undefined;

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
