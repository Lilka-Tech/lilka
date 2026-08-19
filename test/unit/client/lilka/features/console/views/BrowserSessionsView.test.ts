import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const createMutate = mock();
const updateMutate = mock();
let sessionsData: unknown[] = [];

const mutation = (mutate: (payload: unknown) => unknown, options?: { onSuccess?: () => void }) => ({
  mutate: (payload: unknown, callOptions?: { onSuccess?: () => void }) => {
    mutate(payload);
    callOptions?.onSuccess?.();
    options?.onSuccess?.();
  },
  isPending: false,
  variables: undefined,
  error: null,
});

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ browseSessionRouter: { queryBrowseSessions: { invalidate: mock() } } }),
    browseSessionRouter: {
      queryBrowseSessions: { useQuery: () => ({ data: sessionsData, isLoading: false }) },
      createBrowseSession: { useMutation: (options: { onSuccess?: () => void }) => mutation(createMutate, options) },
      updateBrowseSession: { useMutation: (options: { onSuccess?: () => void }) => mutation(updateMutate, options) },
      stopBrowseSession: { useMutation: () => mutation(mock()) },
      openBrowseLoginWindow: { useMutation: () => mutation(mock()) },
      testBrowseSession: { useMutation: () => mutation(mock()) },
    },
    agentRouter: { queryAgents: { useQuery: () => ({ data: [] }) } },
    agencyRouter: { queryAgencies: { useQuery: () => ({ data: [] }) } },
    projectRouter: { queryProjects: { useQuery: () => ({ data: [] }) } },
  },
}));

const { BrowserSessionsView, isValidBrowserRefreshInterval, resolveBrowserRefreshInterval } =
  require('@/client/lilka/features/console/views/BrowserSessionsView') as typeof import('@/client/lilka/features/console/views/BrowserSessionsView');

let root: Root;
let container: HTMLDivElement;

function inputByLabel(label: string): HTMLInputElement {
  const candidate = [...container.querySelectorAll('label')].find((element) => element.textContent?.includes(label));
  const input = candidate?.querySelector('input');
  if (!(input instanceof globalThis.HTMLInputElement)) throw new Error(`Input not found for label: ${label}`);
  return input;
}

function setInput(input: HTMLInputElement, value: string) {
  input.value = value;
  const reactPropsKey = Object.keys(input).find((key) => key.startsWith('__reactProps'));
  const reactProps = reactPropsKey
    ? (input as unknown as Record<string, { onChange?: (event: { target: HTMLInputElement }) => void }>)[reactPropsKey]
    : undefined;
  reactProps?.onChange?.({ target: input });
}

async function renderView() {
  await act(async () => root.render(createElement(BrowserSessionsView, { embedded: true })));
}

describe('BrowserSessionsView refresh settings', () => {
  beforeEach(() => {
    const window = new Window();
    Object.assign(globalThis, {
      window,
      document: window.document,
      navigator: window.navigator,
      Node: window.Node,
      Element: window.Element,
      HTMLElement: window.HTMLElement,
      HTMLInputElement: window.HTMLInputElement,
      Event: window.Event,
      InputEvent: window.InputEvent,
      MouseEvent: window.MouseEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = window.document.createElement('div') as unknown as HTMLDivElement;
    window.document.body.append(container);
    root = createRoot(container);
    sessionsData = [];
    createMutate.mockClear();
    updateMutate.mockClear();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('toggles dependent fields and exposes accessible descriptions and validation', async () => {
    await renderView();

    const toggle = inputByLabel('Atualizar sessão automaticamente');
    expect(toggle.checked).toBe(false);
    expect(toggle.getAttribute('aria-describedby')).toBe('browser-refresh-description');
    expect(container.querySelector('#browser-refresh-description')?.textContent).toContain('Sessões paradas');
    expect(container.textContent).not.toContain('Intervalo');

    await act(async () => toggle.click());
    const interval = inputByLabel('Intervalo');
    expect(interval.value).toBe('30');
    expect(interval.getAttribute('aria-describedby')).toBe('browser-refresh-interval-help');

    await act(async () => setInput(interval, '0'));
    expect(interval.getAttribute('aria-invalid')).toBe('true');
    expect(interval.getAttribute('aria-describedby')).toContain('browser-refresh-interval-error');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('número inteiro');
    expect((container.querySelector('button.lk-primary') as HTMLButtonElement).disabled).toBe(true);
  });

  it('preserves fields across toggle changes and sends a safe payload while a hidden interval is invalid', async () => {
    await renderView();
    const name = inputByLabel('Nome');
    const toggle = inputByLabel('Atualizar sessão automaticamente');

    await act(async () => {
      setInput(name, 'Sessão principal');
      toggle.click();
    });
    await act(async () => {
      setInput(inputByLabel('Intervalo'), '45');
      setInput(inputByLabel('URL de atualização'), ' https://example.com/inbox ');
    });
    await act(async () => toggle.click());
    expect(container.textContent).not.toContain('Intervalo');
    await act(async () => toggle.click());
    expect(inputByLabel('Intervalo').value).toBe('45');
    expect(inputByLabel('URL de atualização').value).toBe(' https://example.com/inbox ');

    await act(async () => setInput(inputByLabel('Intervalo'), '0'));
    await act(async () => toggle.click());
    const createButton = container.querySelector('button.lk-primary') as HTMLButtonElement;
    expect(createButton.disabled).toBe(false);
    await act(async () => createButton.click());

    expect(createMutate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Sessão principal', refreshEnabled: false, refreshIntervalMinutes: 30, refreshUrl: 'https://example.com/inbox' }),
    );
    expect(inputByLabel('Nome').value).toBe('');
    const resetToggle = inputByLabel('Atualizar sessão automaticamente');
    expect(resetToggle.checked).toBe(false);
    await act(async () => resetToggle.click());
    expect(inputByLabel('Intervalo').value).toBe('30');
    expect(inputByLabel('URL de atualização').value).toBe('');
  });

  it('sends only the refresh flag when activating an existing session', async () => {
    sessionsData = [
      {
        id: 'session-1',
        name: 'Sessão existente',
        cliSessionName: 'existing',
        scope: 'user',
        projectId: null,
        agencyId: null,
        agentId: null,
        target: 'local',
        headless: true,
        defaultForScope: false,
        status: 'active',
        lastUrl: null,
        refreshEnabled: false,
        refreshIntervalMinutes: 30,
        refreshUrl: null,
        lastRefreshAt: null,
        metadata: null,
      },
    ];
    await renderView();
    const expand = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Sessões salvas'));
    await act(async () => expand?.click());
    const activate = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Ativar refresh');
    await act(async () => activate?.click());

    expect(updateMutate).toHaveBeenCalledWith({ id: 'session-1', refreshEnabled: true });
  });

  it('accepts only integer intervals between 1 and 1440 minutes', () => {
    expect(isValidBrowserRefreshInterval('1')).toBe(true);
    expect(isValidBrowserRefreshInterval('30')).toBe(true);
    expect(isValidBrowserRefreshInterval('1440')).toBe(true);

    for (const value of ['', '0', '-1', '1.5', '1441', 'invalid']) {
      expect(isValidBrowserRefreshInterval(value)).toBe(false);
    }
  });

  it('keeps a valid configured interval and falls back to the server default for a hidden invalid value', () => {
    expect(resolveBrowserRefreshInterval('45')).toBe(45);
    expect(resolveBrowserRefreshInterval('')).toBe(30);
    expect(resolveBrowserRefreshInterval('0')).toBe(30);
  });
});
