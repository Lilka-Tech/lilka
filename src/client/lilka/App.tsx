import { BrowserRouter } from 'react-router-dom';
import { GlobalErrorBoundary } from './components/molecules/GlobalErrorBoundary/GlobalErrorBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { RecordingSessionsProvider } from './features/projects/contexts/RecordingSessionsContext';
import { AppShell } from './layouts/AppShell';
import { TRPCProvider } from './service';

export function App() {
  return (
    <GlobalErrorBoundary>
      <TRPCProvider>
        <AuthProvider>
          <BrowserRouter>
            <RecordingSessionsProvider>
              <AppShell />
            </RecordingSessionsProvider>
          </BrowserRouter>
        </AuthProvider>
      </TRPCProvider>
    </GlobalErrorBoundary>
  );
}
