import { BrowserRouter } from 'react-router-dom';
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { AppShell } from './layouts/AppShell';
import { TRPCProvider } from './service';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';
import { useEffect } from 'react';

export function App() {
  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  return (
    <GlobalErrorBoundary>
      <TRPCProvider>
        <AuthProvider>
          <AppModeProvider>
            <BrowserRouter>
              <AppShell />
            </BrowserRouter>
          </AppModeProvider>
        </AuthProvider>
      </TRPCProvider>
    </GlobalErrorBoundary>
  );
}
