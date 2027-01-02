import { afterEach, beforeEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { type WorkBrowserAutofillAnchor, WorkBrowserAutofillDropdown } from '@/client/lilka/features/projects/views/browser/WorkBrowserAutofillDropdown';

let win: Window;
let root: Root;
let container: HTMLDivElement;

const baseAnchor: WorkBrowserAutofillAnchor = {
  tabId: 'tab-1',
  fieldToken: 'af-1',
  fieldKind: 'password',
  rect: { left: 100, top: 120, right: 320, bottom: 156, width: 220, height: 36 },
  url: 'https://github.com/login',
  origin: 'https://github.com',
  title: 'Sign in',
  hasUsernameField: true,
  hasPasswordField: true,
  hasConfirmPasswordField: false,
  currentUsername: 'octocat',
};

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  globalThis.window = win as unknown as Window & typeof globalThis;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await win.happyDOM.close();
});

it('unlocks vault, lists matching logins, fills selected item, and supports create-new flow', async () => {
  const fills: unknown[] = [];
  const creates: unknown[] = [];
  let unlocked = false;

  (window as unknown as Record<string, unknown>).electronAPI = {
    workBrowserAutofill: {
      getStatus: async () => ({
        enabled: true,
        configured: true,
        unlocked,
        providerId: '1password',
        providerLabel: '1Password',
        defaultVault: 'v1',
        healthStatus: unlocked ? 'ready' : 'locked',
      }),
      listForUrl: async () => ({
        unlocked: true,
        candidates: [{ id: 'gh-1', title: 'GitHub', username: 'octocat', urls: ['https://github.com'], vaultId: 'v1', vaultName: 'Work' }],
      }),
      unlock: async () => {
        unlocked = true;
        return {
          unlocked: true,
          candidates: [{ id: 'gh-1', title: 'GitHub', username: 'octocat', urls: ['https://github.com'], vaultId: 'v1', vaultName: 'Work' }],
          vaults: [{ id: 'v1', name: 'Work' }],
        };
      },
      lock: async () => {
        unlocked = false;
        return { unlocked: false };
      },
      listVaults: async () => [{ id: 'v1', name: 'Work' }],
      generatePassword: async () => ({ password: 'StrongGenerated!Password2026' }),
      fill: async (payload: unknown) => {
        fills.push(payload);
        return { ok: true, hasTotp: false };
      },
      copyTotp: async () => ({ ok: true }),
      createAndFill: async (payload: unknown) => {
        creates.push(payload);
        return { ok: true, item: { id: 'new-1', title: 'github.com', username: 'octocat', urls: ['https://github.com'], vaultId: 'v1', vaultName: 'Work' } };
      },
    },
  };

  let dismissed = 0;
  await act(async () => {
    root.render(<WorkBrowserAutofillDropdown projectId="proj-1" anchor={baseAnchor} onDismiss={() => (dismissed += 1)} />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });

  // Locked state shows Touch ID unlock button
  const unlockBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('Touch ID'));
  expect(unlockBtn).toBeTruthy();
  await act(async () => {
    unlockBtn?.click();
  });

  // Unlocked state shows matching login
  expect(container.textContent).toContain('GitHub');
  expect(container.textContent).toContain('octocat');
  const candidateBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('GitHub'));
  await act(async () => {
    candidateBtn?.click();
  });
  expect(fills).toHaveLength(1);
  expect(dismissed).toBe(1);

  // Create mode generates password and invokes createAndFill
  await act(async () => {
    root.render(
      <WorkBrowserAutofillDropdown
        projectId="proj-1"
        anchor={{ ...baseAnchor, fieldKind: 'new-password', fieldToken: 'af-2' }}
        onDismiss={() => (dismissed += 1)}
      />,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
  const form = container.querySelector('form');
  expect(form).toBeTruthy();
  await act(async () => {
    form?.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event);
  });
  expect(creates).toHaveLength(1);
});
