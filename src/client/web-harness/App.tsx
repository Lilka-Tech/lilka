import { WebHarnessChrome } from './WebHarnessChrome';
import { WebHarnessRoutes } from './WebHarnessRoutes';

// Web harness shell (WHARN-01/05/06). Mounted under TRPCProvider +
// AuthProvider + BrowserRouter (see main.tsx). WebHarnessChrome replaces the
// desktop AppShell and omits chat and home; inside it, only the harness routes
// render (project picker + reused HarnessLayout under ActiveProjectProvider and
// the access guard). Chat and the desktop home are never routed here.
export function App() {
  return (
    <WebHarnessChrome>
      <WebHarnessRoutes />
    </WebHarnessChrome>
  );
}
