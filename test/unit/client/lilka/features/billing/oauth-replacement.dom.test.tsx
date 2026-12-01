import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const calls: string[] = [];
let initGate: Promise<void> | null = null;
let completions = 0;
let rejectCompletion!: (error: Error) => void;
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      oAuthConnectionRouter: {
        oauthConnections: { invalidate: async () => {} },
      },
      modelRouter: { queryModels: { invalidate: async () => {} } },
    }),
    oAuthConnectionRouter: {
      oauthSupportedProviders: {
        useQuery: () => ({
          data: [
            { name: 'openai', displayName: 'OpenAI (assinatura ChatGPT)' },
            { name: 'github-copilot', displayName: 'GitHub Copilot (assinatura)' },
            { name: 'custom-vendor', displayName: 'Vendor literal' },
          ],
        }),
      },
      oauthConnections: {
        useQuery: () => ({
          data: [
            {
              id: 'old',
              providerName: 'openai-account',
              status: 'connected',
              userEmail: 'previous@example.invalid',
            },
          ],
        }),
      },
      initOAuthFlow: {
        useMutation: () => ({
          mutateAsync: async () => {
            await initGate;
            return {
              authUrl: 'https://example.invalid/authorize',
              externalBrowserOpened: false,
            };
          },
        }),
      },
      completeOAuthFlow: {
        useMutation: () => ({
          mutateAsync: () => {
            completions++;
            return new Promise((_, reject) => {
              rejectCompletion = reject;
            });
          },
        }),
      },
      cancelOAuthFlow: {
        useMutation: () => ({
          mutate: (provider: string) => {
            calls.push(provider);
            rejectCompletion(new Error('cancelled'));
          },
        }),
      },
      disconnectOAuth: {
        useMutation: () => ({
          mutate: () => {
            throw Error('unexpected disconnect');
          },
        }),
      },
    },
  },
}));
mock.module('@/client/lilka/features/console/components/ConsoleCatalogGrid', () => ({
  ConsoleCatalogGrid: ({ items }: any) => (
    <div>
      {items.map((item: any) => (
        <div key={item.id}>
          {item.name}
          {item.description}
          {item.footer}
        </div>
      ))}
    </div>
  ),
}));
it('offers explicit replacement, keeps the saved account visible and cancels without disconnect', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  window.open = (() => ({ location: { href: '' }, close() {} })) as any;
  const { createRoot } = await import('react-dom/client');
  const { OAuthTab } = await import('@/client/lilka/features/console/views/AiView/OAuthTab');
  const host = window.document.createElement('div');
  window.document.body.append(host);
  const root = createRoot(host as any);
  try {
    await act(async () => root.render(<OAuthTab />));
    const button = (text: string) => [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === text)!;
    expect(host.textContent).toContain('OpenAI (ChatGPT subscription)');
    expect(host.textContent).toContain('GitHub Copilot (subscription)');
    expect(host.textContent).toContain('Vendor literal');
    expect(button('Replace account')).toBeDefined();
    expect(host.textContent).toContain('previous@example.invalid');
    await act(async () => button('Replace account').click());
    expect(button('Cancel')).toBeDefined();
    expect(host.textContent).toContain('previous@example.invalid');
    await act(async () => button('Cancel').click());
    expect(calls).toEqual(['openai']);
    expect(button('Replace account')).toBeDefined();
  } finally {
    await act(async () => root.unmount());
    window.happyDOM.abort();
  }
});

it('cancels again after a late initiation response when the view has unmounted', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let release!: () => void;
  initGate = new Promise((resolve) => {
    release = resolve;
  });
  rejectCompletion = () => {};
  const before = completions,
    count = calls.length;
  const popup = { location: { href: '' }, close() {} };
  window.open = (() => popup) as any;
  const { createRoot } = await import('react-dom/client');
  const { OAuthTab } = await import('@/client/lilka/features/console/views/AiView/OAuthTab');
  const host = window.document.createElement('div');
  window.document.body.append(host);
  const root = createRoot(host as any);
  try {
    await act(async () => root.render(<OAuthTab />));
    await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Replace account')!.click());
    await act(async () => root.unmount());
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(completions).toBe(before);
    expect(popup.location.href).toBe('');
    expect(calls.slice(count)).toEqual(['openai', 'openai']);
  } finally {
    initGate = null;
    window.happyDOM.abort();
  }
});
