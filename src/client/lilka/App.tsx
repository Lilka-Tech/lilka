import { BrowserRouter } from 'react-router-dom';
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { AppShell } from './layouts/AppShell';
import { TRPCProvider } from './service';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';

export function App() {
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
