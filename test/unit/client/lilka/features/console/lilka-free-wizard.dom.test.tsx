import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const openSite = mock(() => {});
mock.module('@/client/lilka/lib/electron', () => ({
  openExternalUrl: openSite,
}));
const apiKeys = [
  {
    provider: 'openrouter',
    displayName: 'OpenRouter',
    keyCreationUrl: 'https://openrouter.ai/keys',
    configured: false,
  },
  {
    provider: 'groq',
    displayName: 'Groq',
    keyCreationUrl: 'https://console.groq.com/keys',
    configured: true,
  },
  {
    provider: 'nvidia-nim',
    displayName: 'NVIDIA NIM',
    keyCreationUrl: 'https://build.nvidia.com',
    configured: false,
  },
];
const report = () => ({
  acps: [{ registryId: 'kilo', installed: true, healthy: true, loginStarted: false }],
  apiKeySites: apiKeys.filter((step) => !step.configured),
  oauth: { provider: 'github-copilot', connected: true },
});
const loginAll = mock(async (): Promise<any> => report());
const applyKey = mock(async (_input: any): Promise<any> => ({ configured: true }));
const initOAuth = mock(async () => ({
  authUrl: 'https://github.com/login',
  externalBrowserOpened: false,
}));
const completeOAuth = mock(async () => ({}));
const install = mock(async () => ({ id: 'kilo', healthy: true, error: null }));
const invalidate = mock(async () => {});
const operation = (call: (...args: any[]) => Promise<any>) => ({
  useMutation: () => {
    const [isPending, setPending] = useState(false);
    return {
      isPending,
      mutateAsync: async (...args: any[]) => {
        setPending(true);
        try {
          return await call(...args);
        } finally {
          setPending(false);
        }
      },
    };
  },
});
const utils = {
  freeSetupRouter: { describeFreeSetup: { invalidate } },
  modelRouter: { queryModels: { invalidate } },
  acpRouter: { queryAcpProviders: { invalidate } },
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    freeSetupRouter: {
      describeFreeSetup: {
        useQuery: () => ({
          data: {
            apiKeys,
            acps: [
              { registryId: 'kilo', name: 'Kilo', installed: true, healthy: false, distributionType: 'npx' },
              { registryId: 'goose', name: 'Goose', installed: false, healthy: false, distributionType: 'binary' },
            ],
            oauth: [],
          },
          isLoading: false,
          isError: false,
        }),
      },
      loginAllFree: operation(loginAll),
      applyFreeApiKey: operation(applyKey),
      initFreeOAuth: operation(initOAuth),
      completeFreeOAuth: operation(completeOAuth),
      installFreeAcp: operation(install),
    },
  },
}));
const { createRoot } = await import('react-dom/client');
const { LilkaFreeSetupDialog, LilkaFreeWizard } = await import('@/client/lilka/features/console/views/AiView/LilkaFreeWizard');
const { setUiLanguage } = await import('@/client/lilka/i18n');
let root: ReturnType<typeof createRoot>;
const close = mock(() => {});
function button(text: string) {
  const element = [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
  if (!element) throw new Error(`Missing button: ${text}`);
  return element as HTMLButtonElement;
}
async function click(text: string) {
  await act(async () => button(text).click());
}
function input() {
  return document.querySelector('input[type="password"]') as HTMLInputElement;
}
async function typeKey(value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input(), value);
    input().dispatchEvent(new browser.Event('input', { bubbles: true }));
  });
}
async function submit() {
  await act(async () => document.querySelector('form')?.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true })));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
beforeEach(async () => {
  setUiLanguage('en');
  loginAll.mockReset();
  loginAll.mockImplementation(async () => report());
  applyKey.mockReset();
  applyKey.mockImplementation(async () => ({ configured: true }));
  openSite.mockClear();
  close.mockClear();
  invalidate.mockClear();
  initOAuth.mockClear();
  completeOAuth.mockClear();
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<LilkaFreeSetupDialog open onClose={close} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

it('attempts native ACP connections before opening the first API key site and opens sites one at a time', async () => {
  const pending = deferred<any>();
  loginAll.mockImplementationOnce(() => pending.promise);
  await click('Connect agents and sign in');
  expect(openSite).not.toHaveBeenCalled();
  expect(input()).toBeNull();
  await act(async () => pending.resolve(report()));
  expect(document.body.textContent).toContain('Kilo');
  expect(openSite).not.toHaveBeenCalled();
  await click('Continue to API keys');
  expect(openSite.mock.calls).toEqual([['https://openrouter.ai/keys']]);
  expect(document.activeElement).toBe(input());
  expect(document.querySelectorAll('input[type="password"]')).toHaveLength(1);
  await typeKey('  synthetic-key  ');
  await submit();
  expect(applyKey).toHaveBeenCalledWith({
    provider: 'openrouter',
    apiKey: 'synthetic-key',
  });
  expect(openSite.mock.calls).toEqual([['https://openrouter.ai/keys'], ['https://build.nvidia.com']]);
  expect(input().value).toBe('');
  await click('Skip');
  expect(input()).toBeNull();
  expect(document.body.textContent).toContain('Setup steps finished.');
});

it('offers install consent for agents that are not installed yet', async () => {
  expect(document.body.textContent).toContain('ACP agents');
  expect(document.body.textContent).toContain('Goose');
  expect(document.body.textContent).toContain('Not installed');
  const installButtons = [...document.querySelectorAll('button')].filter((item) => item.textContent?.trim() === 'Install ACP agent');
  expect(installButtons.length).toBeGreaterThan(0);
  await act(async () => (installButtons[0] as HTMLButtonElement).click());
  expect(document.body.textContent).toContain('downloads and runs the agent locally');
  await click('Continue');
  expect(install).toHaveBeenCalledWith({ registryId: 'goose' });
});
it('keeps the key and current provider after a failed save; disables navigation while saving', async () => {
  await click('Connect agents and sign in');
  await click('Continue to API keys');
  const pending = deferred<any>();
  applyKey.mockImplementationOnce(() => pending.promise);
  await typeKey('synthetic-key');
  await submit();
  expect(button('Skip').disabled).toBe(true);
  expect(button('Saving…').disabled).toBe(true);
  expect(input().disabled).toBe(true);
  await act(async () => pending.reject(new Error('Key rejected')));
  expect(document.body.textContent).toContain('Key rejected');
  expect(input().value).toBe('synthetic-key');
  expect(openSite).toHaveBeenCalledTimes(1);
  await submit();
  expect(openSite).toHaveBeenCalledTimes(2);
  expect(input().value).toBe('');
});
it('lets users replace an existing key individually without installing agents or opening other sites', async () => {
  const buttons = [...document.querySelectorAll('button')].filter((item) => item.textContent?.trim() === 'Enter key');
  await act(async () => (buttons[1] as HTMLButtonElement).click());
  expect(loginAll).not.toHaveBeenCalled();
  expect(openSite.mock.calls).toEqual([['https://console.groq.com/keys']]);
  await typeKey('replacement');
  await submit();
  expect(applyKey).toHaveBeenCalledWith({
    provider: 'groq',
    apiKey: 'replacement',
  });
  expect(input()).toBeNull();
  expect(button('Connect agents and sign in')).toBeDefined();
});
it('does not require a failed optional OAuth connection to finish adding API keys', async () => {
  loginAll.mockImplementationOnce(async () => ({
    ...report(),
    oauth: { provider: 'github-copilot', connected: false },
  }));
  completeOAuth.mockImplementationOnce(async () => {
    throw new Error('OAuth expired');
  });
  await click('Connect agents and sign in');
  await click('Connect account');
  expect(document.body.textContent).toContain('OAuth expired');
  await click('Continue to API keys');
  expect(input()).not.toBeNull();
  expect(openSite.mock.calls[0]).toEqual(['https://github.com/login']);
  expect(openSite.mock.calls[1]).toEqual(['https://openrouter.ai/keys']);
});
it('does not close the modal with Escape during a key save', async () => {
  await click('Connect agents and sign in');
  await click('Continue to API keys');
  const pending = deferred<any>();
  applyKey.mockImplementationOnce(() => pending.promise);
  await typeKey('synthetic-key');
  await submit();
  await act(async () => document.querySelector('dialog')!.dispatchEvent(new browser.Event('cancel', { cancelable: true })));
  expect(close).not.toHaveBeenCalled();
  await act(async () => pending.resolve({ configured: true }));
  await act(async () => document.querySelector('dialog')!.dispatchEvent(new browser.Event('cancel', { cancelable: true })));
  expect(close).toHaveBeenCalledTimes(1);
});

it('reports an incomplete setup when all connections fail and all keys are skipped', async () => {
  apiKeys[1].configured = false;
  loginAll.mockImplementationOnce(async () => ({
    ...report(),
    acps: [
      {
        registryId: 'kilo',
        installed: false,
        healthy: false,
        installError: 'Install failed',
        loginStarted: false,
      },
    ],
    oauth: { provider: 'github-copilot', connected: false },
  }));
  try {
    await click('Connect agents and sign in');
    await click('Continue to API keys');
    await click('Skip');
    await click('Skip');
    await click('Skip');
    expect(document.body.textContent).toContain('No free resource is connected yet');
    expect(document.body.textContent).not.toContain('Setup steps finished.');
  } finally {
    apiKeys[1].configured = true;
  }
});

it('lets the user close the modal while native browser logins remain in progress', async () => {
  const pending = deferred<any>();
  loginAll.mockImplementationOnce(() => pending.promise);
  await click('Connect agents and sign in');
  await act(async () => document.querySelector('dialog')!.dispatchEvent(new browser.Event('cancel', { cancelable: true })));
  expect(close).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(report()));
});

it('hides the setup card after a free resource has been configured', async () => {
  await act(async () => root.render(<LilkaFreeWizard />));
  expect(document.body.textContent).not.toContain('Lilka Free');
  expect(document.querySelector('button')).toBeNull();
});

it('shows setup before configuration and removes it when a key becomes configured', async () => {
  const previous = apiKeys.map((entry) => entry.configured);
  try {
    for (const entry of apiKeys) entry.configured = false;
    await act(async () => root.render(<LilkaFreeWizard />));
    expect(document.body.textContent).toContain('Set up Lilka Free');
    apiKeys[0]!.configured = true;
    await act(async () => root.render(<LilkaFreeWizard />));
    expect(document.querySelector('button')).toBeNull();
  } finally {
    apiKeys.forEach((entry, index) => {
      entry.configured = previous[index]!;
    });
  }
});
