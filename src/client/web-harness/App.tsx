import { WebHarnessRoutes } from './WebHarnessRoutes';

// Web harness shell (WHARN-01/05). Mounted under TRPCProvider + AuthProvider +
// BrowserRouter (see main.tsx). It renders only the harness routes — the
// project picker and the reused HarnessLayout under ActiveProjectProvider and
// the access guard. Chat and the desktop home are never routed here (WHARN-06).
export function App() {
  return (
    <div data-web-harness-root>
      <WebHarnessRoutes />
    </div>
  );
}
