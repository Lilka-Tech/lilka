import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TRPCProvider } from './service';
import { AppShell } from './components/shell/AppShell';

export function App() {
  return (
    <TRPCProvider>
      <AuthProvider>
        <AppModeProvider>
          <AppShell />
        </AppModeProvider>
      </AuthProvider>
    </TRPCProvider>
  );
}
