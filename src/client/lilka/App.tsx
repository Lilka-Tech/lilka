import { BrowserRouter } from 'react-router-dom';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { AppShell } from './layouts/AppShell';
import { TRPCProvider } from './service';

export function App() {
  return (
    <GlobalErrorBoundary>
      <TRPCProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppShell />
          </BrowserRouter>
        </AuthProvider>
      </TRPCProvider>
    </GlobalErrorBoundary>
  );
}
