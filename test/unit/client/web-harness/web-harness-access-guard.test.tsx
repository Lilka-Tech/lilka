import { beforeEach, expect, it, mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

// Start from a clean module-mock registry so this file is order-independent
// when the whole web-harness suite runs in one process.
mock.restore();

// Guard decision inputs, mutated per test. The guard is UX-only (AD-014); these
// tests assert each branch's rendered outcome for WHARN-02/03/04.
let authState: { isAuthenticated: boolean; isLoading: boolean };
let projectState: { isShared: boolean; remoteId: string | null; isError: boolean; isProjectLoading: boolean };

mock.module('@/client/lilka/contexts/AuthContext', () => ({ useAuth: () => authState }));
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({ useActiveProject: () => projectState }));
mock.module('react-router-dom', () => ({
  Navigate: ({ to }: { to: string }) => <div data-navigate-to={to} />,
}));

const { WebHarnessAccessGuard, LOGIN_ROUTE } = await import('@/client/web-harness/WebHarnessAccessGuard');

function render() {
  return renderToStaticMarkup(
    <WebHarnessAccessGuard>
      <section data-testid="harness">HARNESS</section>
    </WebHarnessAccessGuard>,
  );
}

beforeEach(() => {
  authState = { isAuthenticated: true, isLoading: false };
  projectState = { isShared: true, remoteId: 'remote-1', isError: false, isProjectLoading: false };
});

it('redirects an unauthenticated visitor to the Lilka login (WHARN-02)', () => {
  authState = { isAuthenticated: false, isLoading: false };
  const html = render();
  expect(html).toContain(`data-navigate-to="${LOGIN_ROUTE}"`);
  expect(html).not.toContain('HARNESS');
});

it('shows 403 for an authenticated non-member the server rejected (WHARN-03)', () => {
  projectState = { isShared: false, remoteId: null, isError: true, isProjectLoading: false };
  const html = render();
  expect(html).toContain('data-web-harness-guard="forbidden"');
  expect(html).toContain('403');
  expect(html).not.toContain('HARNESS');
});

it('hides a purely local (non-cloud) project (WHARN-04)', () => {
  projectState = { isShared: false, remoteId: null, isError: false, isProjectLoading: false };
  const html = render();
  expect(html).toContain('data-web-harness-guard="hidden"');
  expect(html).not.toContain('HARNESS');
});

it('renders the harness for an authenticated member of a cloud project (WHARN-01/05)', () => {
  const html = render();
  expect(html).toContain('data-web-harness-guard="granted"');
  expect(html).toContain('HARNESS');
  expect(html).not.toContain('data-navigate-to');
});
