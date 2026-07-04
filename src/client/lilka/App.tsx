import { BrowserRouter } from 'react-router-dom';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { BrowserCommandBridge } from './features/browser/BrowserCommandBridge';
import { AppShell } from './layouts/AppShell';
import { TRPCProvider } from './service';

export function App() {
  return (
    <GlobalErrorBoundary>
      <TRPCProvider>
        <AuthProvider>
          <BrowserCommandBridge />
          <BrowserRouter>
            <AppShell />
          </BrowserRouter>
        </AuthProvider>
      </TRPCProvider>
    </GlobalErrorBoundary>
  );
}
