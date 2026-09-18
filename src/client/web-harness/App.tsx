// Web harness shell (WHARN-01). The Vite target mounts this under
// TRPCProvider + AuthProvider (see main.tsx), pointing the tRPC client at the
// Cloud API. Routing and the mounted HarnessLayout are wired in later tasks
// (T6). This root only establishes the target so it builds and boots.
export function App() {
  return <div data-web-harness-root />;
}
