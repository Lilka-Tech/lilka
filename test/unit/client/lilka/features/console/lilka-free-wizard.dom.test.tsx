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
    provider: 'kilo-gateway',
    displayName: 'Kilo Gateway',
    keyCreationUrl: 'https://kilo.ai',
    configured: true,
    keyless: true,
  },
  {
    provider: 'ovhcloud',
    displayName: 'OVHcloud AI',
    keyCreationUrl: 'https://endpoints.ai.cloud.ovh.net',
    configured: true,
    keyless: true,
  },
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
    provider: 'runcrate',
    displayName: 'Runcrate',
    keyCreationUrl: 'https://www.runcrate.ai/inference/free',
    configured: false,
  },
  {
    provider: 'cloudflare',
    displayName: 'Cloudflare Workers AI',
    keyCreationUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    configured: false,
    requiresAccountId: true,
  },
];

const applyKey = mock(async (_input: any): Promise<any> => ({ configured: true }));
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
  providerRouter: { queryProviders: { invalidate } },
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    freeSetupRouter: {
      describeFreeSetup: {
        useQuery: () => ({
          data: { apiKeys },
          isLoading: false,
          isError: false,
        }),
      },
      applyFreeApiKey: operation(applyKey),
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
function passwordInput() {
  return document.querySelector('input[type="password"]') as HTMLInputElement;
}
function textInput() {
  return document.querySelector('input[type="text"]') as HTMLInputElement;
}
async function typeInto(element: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(element, value);
    element.dispatchEvent(new browser.Event('input', { bubbles: true }));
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
  applyKey.mockReset();
  applyKey.mockImplementation(async () => ({ configured: true }));
  openSite.mockClear();
  close.mockClear();
  invalidate.mockClear();
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<LilkaFreeSetupDialog open onClose={close} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

it('displays keyless and permanent API-key HTTP providers with practical hints and zero ACP/OAuth UI', () => {
  const content = document.body.textContent ?? '';
  expect(content).toContain('3 of 6 HTTP providers ready');
  expect(content).toContain('Ready without a key (2)');
  expect(content).toContain('Kilo Gateway');
  expect(content).toContain('OVHcloud AI');
  expect(content).toContain('Permanent free API key HTTP providers (4)');
  expect(content).toContain('OpenRouter');
  expect(content).toContain('Runcrate');
  expect(content).toContain('GitHub (account >= 30 days old');
  expect(content).toContain('Cloudflare Workers AI');
  expect(content).toContain('Account ID');
  expect(content).not.toContain('ACP agents');
  expect(content).not.toContain('Connect account');
});

it('walks through pending HTTP API keys one at a time, supports Cloudflare Account ID, and finishes', async () => {
  await click('Set up pending keys step by step (3)');
  expect(openSite.mock.calls).toEqual([['https://openrouter.ai/keys']]);
  expect(document.activeElement).toBe(passwordInput());

  await typeInto(passwordInput(), '  synthetic-or-key  ');
  await submit();
  expect(applyKey).toHaveBeenCalledWith({
    provider: 'openrouter',
    apiKey: 'synthetic-or-key',
  });

  // Next pending key: Runcrate
  expect(openSite.mock.calls).toEqual([['https://openrouter.ai/keys'], ['https://www.runcrate.ai/inference/free']]);
  expect(passwordInput().value).toBe('');
  await click('Skip');

  // Next pending key: Cloudflare (requires Account ID)
  expect(openSite.mock.calls).toEqual([
    ['https://openrouter.ai/keys'],
    ['https://www.runcrate.ai/inference/free'],
    ['https://dash.cloudflare.com/profile/api-tokens'],
  ]);
  await typeInto(passwordInput(), 'cf-token');
  expect(button('Save and continue').disabled).toBe(true);
  await typeInto(textInput(), 'acct_987654321');
  expect(button('Save and continue').disabled).toBe(false);
  await submit();

  expect(applyKey).toHaveBeenLastCalledWith({
    provider: 'cloudflare',
    apiKey: 'cf-token',
    accountId: 'acct_987654321',
  });
  expect(passwordInput()).toBeNull();
  expect(document.body.textContent).toContain('Setup steps finished.');
});

it('keeps the key and current provider after a failed save and blocks navigation and Escape while saving', async () => {
  await click('Set up pending keys step by step (3)');
  const pending = deferred<any>();
  applyKey.mockImplementationOnce(() => pending.promise);
  await typeInto(passwordInput(), 'synthetic-key');
  await submit();
  expect(button('Skip').disabled).toBe(true);
  expect(button('Saving…').disabled).toBe(true);
  expect(passwordInput().disabled).toBe(true);

  await act(async () => document.querySelector('dialog')!.dispatchEvent(new browser.Event('cancel', { cancelable: true })));
  expect(close).not.toHaveBeenCalled();

  await act(async () => pending.reject(new Error('Key rejected')));
  expect(document.body.textContent).toContain('Key rejected');
  expect(passwordInput().value).toBe('synthetic-key');
  expect(openSite).toHaveBeenCalledTimes(1);

  await submit();
  expect(openSite).toHaveBeenCalledTimes(2);
  expect(passwordInput().value).toBe('');

  await act(async () => document.querySelector('dialog')!.dispatchEvent(new browser.Event('cancel', { cancelable: true })));
  expect(close).toHaveBeenCalledTimes(1);
});

it('lets users replace an existing key individually without opening other provider sites', async () => {
  await click('Replace key');
  expect(openSite.mock.calls).toEqual([['https://console.groq.com/keys']]);
  await typeInto(passwordInput(), 'replacement');
  await submit();
  expect(applyKey).toHaveBeenCalledWith({
    provider: 'groq',
    apiKey: 'replacement',
  });
  expect(passwordInput()).toBeNull();
  expect(button('Set up pending keys step by step (3)')).toBeDefined();
});

it('reports an incomplete setup when no HTTP provider is ready and all pending keys are skipped', async () => {
  const previous = apiKeys.map((entry) => entry.configured);
  try {
    for (const entry of apiKeys) entry.configured = false;
    await act(async () => root.render(<LilkaFreeSetupDialog open onClose={close} />));
    await click('Set up pending keys step by step (4)');
    await click('Skip');
    await click('Skip');
    await click('Skip');
    await click('Skip');
    expect(document.body.textContent).toContain('No free HTTP provider is ready yet');
    expect(document.body.textContent).not.toContain('Setup steps finished.');
  } finally {
    apiKeys.forEach((entry, index) => {
      entry.configured = previous[index]!;
    });
  }
});

it('hides the setup summary card once any HTTP provider is ready and shows it when none is ready', async () => {
  const previous = apiKeys.map((entry) => entry.configured);
  try {
    await act(async () => root.render(<LilkaFreeWizard />));
    expect(document.body.textContent).not.toContain('Lilka Free');
    expect(document.querySelector('button')).toBeNull();

    for (const entry of apiKeys) entry.configured = false;
    await act(async () => root.render(<LilkaFreeWizard />));
    expect(document.body.textContent).toContain('Set up Lilka Free');
  } finally {
    apiKeys.forEach((entry, index) => {
      entry.configured = previous[index]!;
    });
  }
});
