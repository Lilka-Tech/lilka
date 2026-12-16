import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

const initialBrowser = new Window();
Object.assign(globalThis, { window: initialBrowser, document: initialBrowser.document, navigator: initialBrowser.navigator });
const { createRoot } = await import('react-dom/client');
const { CookiesInspectorTab } = await import('@/client/lilka/features/projects/views/browser/profile/CookiesInspectorTab');
const { AgentAuditTab } = await import('@/client/lilka/features/projects/views/browser/profile/AgentAuditTab');

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    Event: browser.Event,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  (window as unknown as { electronAPI?: unknown }).electronAPI = {
    workBrowserProfile: {
      listCookies: async () =>
        Array.from({ length: 12 }, (_, idx) => ({
          domain: '.example.com',
          name: `cookie_${idx}`,
          value: `value_${idx}_secret`,
          path: '/',
          secure: true,
          httpOnly: idx % 2 === 0,
          session: false,
          sameSite: 'lax',
        })),
      setCookie: async () => undefined,
      deleteCookies: async () => undefined,
      listAudit: async () =>
        Array.from({ length: 10 }, (_, idx) => ({
          id: `audit-${idx}`,
          timestamp: new Date().toISOString(),
          ok: true,
          category: 'navigation',
          command: 'browser_open',
          domain: 'example.com',
          summary: `Visited page ${idx}`,
        })),
      clearAudit: async () => undefined,
    },
    onWorkBrowserAgentActivity: () => () => undefined,
  };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('Browser Settings full-height listings', () => {
  it('renders CookiesInspectorTab without a fixed maxHeight inner cutoff', async () => {
    await act(async () => {
      root.render(<CookiesInspectorTab projectId="proj-1" />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const list = container.querySelector<HTMLElement>('[data-cookies-list="true"]');
    expect(list).not.toBeNull();
    expect(list?.style.maxHeight).toBe('');
    expect(list?.style.overflowY).toBe('');
    expect(list?.textContent).toContain('.example.com (12)');
    expect(list?.textContent).toContain('cookie_11');
  });

  it('renders AgentAuditTab without a fixed maxHeight inner cutoff', async () => {
    await act(async () => {
      root.render(<AgentAuditTab projectId="proj-1" />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const list = container.querySelector<HTMLElement>('[data-audit-list="true"]');
    expect(list).not.toBeNull();
    expect(list?.style.maxHeight).toBe('');
    expect(list?.style.overflowY).toBe('');
    expect(list?.textContent).toContain('Visited page 9');
  });
});
