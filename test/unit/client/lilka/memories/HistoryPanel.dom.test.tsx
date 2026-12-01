import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

const writes: Array<{ name: string; input: any }> = [];
let principal = 'account-a';
let failOverview = false;
let rejectConfigure = false;
const policy = {
  enabled: false,
  sampleSeconds: 15,
  segmentSeconds: 300,
  idleSeconds: 300,
  curationMinutes: 30,
  maxExecutionSeconds: 600,
  maxReadCalls: 200,
  maxReadTextCharacters: 1000000,
  maxReadImageBytes: 16777216,
  screenshotDays: 7,
  textDays: 30,
  maxBytes: 5368709120,
  excludedApps: [],
  excludedDomains: [],
};
let setting: any = { policy, chroniclesEnabled: false, rules: [], trainingDataConsent: true };
const overview = () => ({
  setting,
  chronicles: [],
  sources: [{ id: 'source-a', localDate: '2026-10-17', kind: 'computer-history', state: 'available' }],
  batches: [{ id: 'batch-a', state: 'failed', errorCode: 'retryable' }],
  captureStatuses: [],
  deliveryGaps: [],
  nextOffset: null,
});
const query = (name: string, read: (input: any) => any) => ({
  useQuery: (input: any, options: any = {}) => useQuery({ queryKey: [name, input], queryFn: async () => read(input), retry: false, ...options }),
});
const mutation = (name: string, apply: (input: any) => any = () => ({})) => ({
  useMutation: (options: any = {}) =>
    useMutation({
      mutationFn: async (input: any) => {
        writes.push({ name, input });
        return apply(input);
      },
      ...options,
    }),
});
mock.module('@/client/lilka/contexts/AuthContext', () => ({ useAuth: () => ({ user: { sub: principal, email: `${principal}@test` }, isLoading: false }) }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    historyRouter: {
      overview: query('overview', () => {
        if (failOverview) throw new Error('overview unavailable');
        return overview();
      }),
      configure: mutation('configure', (input) => {
        if (rejectConfigure) throw new Error('agency needs configuration');
        setting = { ...setting, ...input };
        return overview();
      }),
      storageUsage: query('storage', () => ({ state: 'measured', bytes: 42, files: 1 })),
      readSource: query('source', (input) => ({ state: 'available', text: input.id, screenshot: null })),
      executionJournal: query('journal', () => ({ events: [], nextCursor: null })),
      attributionProjects: query('attribution', () => [{ id: '12345678-1234-1234-1234-123456789abc', name: 'Fixture' }]),
      retryBatch: mutation('retry'),
      reauthorizeBatch: mutation('reauthorize'),
    },
    historyDeletionRouter: { list: query('deletions', () => ({ items: [], nextOffset: null })), request: mutation('delete'), resume: mutation('resume') },
  },
}));
async function setup(projectId?: string, editable = true, initialSurface: string | null = null) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const selections: Array<string | null> = [];
  (browser as any).electronAPI = {
    getDesktopSources: async () => [{ id: 'screen-1', name: 'Screen 1' }],
    getHistoryCaptureStatus: async () => ({ state: initialSurface ? 'capturing' : 'paused', surfaceId: initialSurface }),
    selectHistorySurface: async (id: string | null) => {
      selections.push(id);
      return { state: id ? 'capturing' : 'paused', surfaceId: id };
    },
  };
  const { createRoot } = await import('react-dom/client');
  const { HistoryPanel } = await import('@/client/lilka/features/memories/components/HistoryPanel');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRoot(host as any);
  const flush = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
  };
  const render = async () => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={cache}>
          <HistoryPanel projectId={projectId} editable={editable} />
        </QueryClientProvider>,
      ),
    );
    await flush();
  };
  const click = async (element: any) => {
    await act(async () => element.click());
    await flush();
  };
  const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent === text)!;
  const close = async () => {
    await act(async () => root.unmount());
    cache.clear();
    await browser.happyDOM.abort();
  };
  await render();
  return { host, browser, selections, render, flush, click, button, close };
}
it('requires deliberate consent and surface choice; exposes server rejection, retry and scope-safe recovery contracts', async () => {
  writes.length = 0;
  failOverview = false;
  rejectConfigure = false;
  principal = 'account-a';
  setting = { policy, chroniclesEnabled: false, rules: [], trainingDataConsent: true };
  const ui = await setup();
  try {
    expect(ui.selections).toEqual([]);
    const switches = () => [...ui.host.querySelectorAll('input[role="switch"]')] as any[];
    expect(switches()[0].disabled).toBe(true);
    expect(ui.host.textContent).toContain('including remote providers');
    await ui.click(ui.host.querySelector('input[type="checkbox"]'));
    rejectConfigure = true;
    await ui.click(switches()[0]);
    expect(ui.host.textContent).toContain('agency needs configuration');
    expect(switches()[0].checked).toBe(false);
    expect(writes.at(-1)?.input.processingDisclosureAccepted).toBe(true);
    rejectConfigure = false;
    await ui.click(ui.button('List screens and windows'));
    expect(ui.selections).toEqual([]);
    const select = ui.host.querySelector('select')!;
    await act(async () => {
      select.value = 'screen-1';
      select.dispatchEvent(new ui.browser.Event('change', { bubbles: true }));
    });
    await ui.click(ui.button('Use selected surface'));
    expect(ui.selections).toEqual(['screen-1']);
    await ui.click(ui.button('Pause capture'));
    expect(ui.selections).toEqual(['screen-1', null]);
    const details = ui.host.querySelector('details')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new ui.browser.Event('toggle'));
    });
    await ui.flush();
    expect(ui.host.textContent).toContain('42 bytes');
    await ui.click(
      [...ui.host.querySelectorAll('button')].find(
        (item) => item.closest('article')?.textContent?.includes('batch-a') && item.textContent === 'Reload / retry',
      ),
    );
    expect(writes.at(-1)?.name).toBe('retry');
    expect(writes.at(-1)?.input).toEqual({ id: 'batch-a' });
    expect(ui.button('Reauthorize batch').disabled).toBe(true);
    const checkboxes = [...ui.host.querySelectorAll('input[type="checkbox"]')];
    const auth = checkboxes.find((input) => input.parentElement?.textContent?.includes('authorize this batch'))!;
    await ui.click(auth);
    await ui.click(ui.button('Reauthorize batch'));
    expect(writes.at(-1)).toEqual({ name: 'reauthorize', input: { id: 'batch-a', acknowledgeCurrentPolicy: true } });
    await ui.click(ui.button('Inspect source'));
    expect(ui.host.textContent).toContain('source-a');
    const sourceCheckbox = [...ui.host.querySelectorAll('input')].find((input) => input.parentElement?.textContent?.includes('2026-10-17'))!;
    await ui.click(sourceCheckbox);
    expect(ui.button('Request deletion').disabled).toBe(true);
    const confirmation = [...ui.host.querySelectorAll('input')].find((input) => input.parentElement?.textContent?.includes('confirm deletion'))!;
    await ui.click(confirmation);
    await ui.click(ui.button('Request deletion'));
    expect(writes.at(-1)).toEqual({ name: 'delete', input: { sourceIds: ['source-a'], acknowledgeIncompleteErasure: true } });
    principal = 'account-b';
    await ui.render();
    expect(ui.host.querySelector('details')?.open).toBe(false);
    expect((ui.host.querySelector('input[type="checkbox"]') as any).checked).toBe(false);
  } finally {
    await ui.close();
  }
});
it('project scope sends projectId and disabling requires no processing consent; failed query offers retry', async () => {
  setting = { policy, chroniclesEnabled: true, rules: [], trainingDataConsent: true };
  failOverview = false;
  rejectConfigure = false;
  writes.length = 0;
  const ui = await setup('project-a');
  try {
    expect(ui.host.querySelector('select')).toBeNull();
    await ui.click(ui.host.querySelector('input[role="switch"]'));
    expect(writes.at(-1)).toEqual({ name: 'configure', input: { projectId: 'project-a', chroniclesEnabled: false, processingDisclosureAccepted: false } });
    failOverview = true;
    principal = 'failed-account';
    await ui.render();
    expect(ui.host.textContent).toContain('overview unavailable');
    failOverview = false;
    await ui.click(ui.button('Reload / retry'));
    expect(ui.host.textContent).not.toContain('overview unavailable');
  } finally {
    await ui.close();
  }
});
it('saves authorized rules with the current policy and reloads server settings; web surface controls remain unavailable', async () => {
  principal = 'rules-account';
  failOverview = false;
  rejectConfigure = false;
  setting = { policy, chroniclesEnabled: false, rules: [], trainingDataConsent: true };
  writes.length = 0;
  const ui = await setup();
  try {
    await ui.click(ui.host.querySelector('input[type="checkbox"]'));
    const details = ui.host.querySelector('details')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new ui.browser.Event('toggle'));
    });
    await ui.flush();
    await ui.click(ui.button('Authorize project link'));
    const edit = async (element: any, value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(ui.browser.HTMLInputElement.prototype, 'value')?.set?.call(element, value);
        element.dispatchEvent(new ui.browser.Event('input', { bubbles: true }));
      });
    };
    const project = [...ui.host.querySelectorAll('select')].find((field) => field.getAttribute('aria-label') === 'Project identifier (UUID) 1')!;
    await act(async () => {
      project.value = '12345678-1234-1234-1234-123456789abc';
      project.dispatchEvent(new ui.browser.Event('change', { bubbles: true }));
    });
    const value = [...ui.host.querySelectorAll('label')].find((label) => label.textContent === 'Application, domain or folder')!.querySelector('input')!;
    await edit(value, 'com.example.Editor');
    await ui.click(ui.button('Save settings'));
    expect(writes.at(-1)?.input.rules).toEqual([
      { projectId: '12345678-1234-1234-1234-123456789abc', kind: 'app', value: 'com.example.Editor', authorized: true },
    ]);
    expect(writes.at(-1)?.input.policy.enabled).toBe(false);
    expect(setting.trainingDataConsent).toBe(true);
    expect(ui.host.textContent).not.toContain('training');
    delete (ui.browser as any).electronAPI;
    principal = 'web-account';
    await ui.render();
    expect(ui.host.textContent).toContain('Surface selection requires the desktop app.');
    expect(ui.host.querySelector('fieldset')?.disabled).toBe(true);
  } finally {
    await ui.close();
  }
});
it('readonly mode prevents writes and keyboard focus exposes the switch outline', async () => {
  principal = 'readonly-account';
  setting = { policy, chroniclesEnabled: true, rules: [], trainingDataConsent: true };
  writes.length = 0;
  const ui = await setup('project-a', false);
  try {
    expect(ui.host.textContent).toContain('Project timeline');
    const toggle = ui.host.querySelector('input[role="switch"]')!;
    expect((toggle as any).disabled).toBe(true);
    await ui.click(toggle);
    expect(writes).toHaveLength(0);
    const details = ui.host.querySelector('details')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new ui.browser.Event('toggle'));
    });
    await ui.flush();
    expect(ui.button('Save settings').matches(':disabled')).toBe(true);
    expect(ui.button('Request deletion').disabled).toBe(true);
    expect(ui.host.textContent).toContain('belong to your account across projects');
  } finally {
    await ui.close();
  }
  const editableUi = await setup('project-a');
  try {
    const toggle = editableUi.host.querySelector('input[role="switch"]')!;
    await act(async () => {
      (toggle as any).focus();
    });
    expect(toggle.parentElement?.getAttribute('style')).toContain('outline-color: var(--lk-accent)');
  } finally {
    await editableUi.close();
  }
});
it('polls capture transitions without overlapping reads and discards status older than pause or unmount', async () => {
  principal = 'polling-account';
  setting = { policy, chroniclesEnabled: false, rules: [], trainingDataConsent: true };
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const pending = new Map<any, () => void>();
  globalThis.setTimeout = ((callback: any, delay: number, ...args: any[]) => {
    if (delay === 5000) {
      const handle = {};
      pending.set(handle, () => callback(...args));
      return handle;
    }
    return originalSetTimeout(callback, delay, ...args);
  }) as any;
  globalThis.clearTimeout = ((handle: any) => {
    if (pending.has(handle)) {
      pending.delete(handle);
      return;
    }
    originalClearTimeout(handle);
  }) as any;
  let ui: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    ui = await setup(undefined, true, 'screen-existing');
    expect(ui.host.querySelector('select')?.value).toBe('screen-existing');
    expect(ui.selections).toEqual([]);
    expect(ui.host.querySelector('select')?.textContent).toContain('screen-existing');
    await ui.click(ui.button('List screens and windows'));
    const select = ui.host.querySelector('select')!;
    await act(async () => {
      select.value = 'screen-1';
      select.dispatchEvent(new ui.browser.Event('change', { bubbles: true }));
    });
    expect(pending.size).toBe(1);
    let reads = 0;
    const bridge = (ui.browser as any).electronAPI;
    bridge.getHistoryCaptureStatus = async () => {
      reads++;
      return { state: 'capturing', surfaceId: 'screen-existing' };
    };
    const tick = () => {
      const [handle, callback] = [...pending.entries()][0]!;
      pending.delete(handle);
      callback();
    };
    await act(async () => {
      tick();
    });
    await ui.flush();
    expect(reads).toBe(1);
    expect(ui.host.querySelector('select')?.value).toBe('screen-1');
    expect(ui.host.querySelector('[role="status"]')?.textContent).toBe('Capturing');
    expect(pending.size).toBe(1);
    let finish: ((value: any) => void) | undefined;
    bridge.getHistoryCaptureStatus = () => {
      reads++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    await act(async () => {
      tick();
    });
    await ui.flush();
    expect(pending.size).toBe(0);
    await ui.click(ui.button('Pause capture'));
    await act(async () => {
      finish!({ state: 'capturing', surfaceId: 'screen-1' });
    });
    await ui.flush();
    expect(ui.host.querySelector('[role="status"]')?.textContent).toBe('Paused');
    expect(pending.size).toBe(1);
    await act(async () => {
      tick();
    });
    await ui.flush();
    await ui.close();
    ui = undefined;
    await act(async () => {
      finish!({ state: 'capturing', surfaceId: 'screen-1' });
    });
    expect(pending.size).toBe(0);
  } finally {
    if (ui) await ui.close();
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});
