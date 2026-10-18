import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const writes: Array<Record<string, unknown>> = [];
const loads: string[] = [];
const invalidate = async () => undefined;
const catalog = [
  { id: 'model-x', name: 'Model X', interactionKind: 'generative', provider: { id: 'provider', name: 'openai', billingMode: 'metered' } },
  { id: 'choice', name: 'Choice', interactionKind: 'choice', provider: { id: 'provider', name: 'typesafe' } },
  { id: 'free', name: 'Lilka Free', interactionKind: 'generative', provider: { id: 'free-provider', name: 'lilka-free' }, executionSequence: null },
  {
    id: 'custom',
    name: 'Existing route',
    interactionKind: 'generative',
    provider: { id: 'custom-provider', name: 'custom-models' },
    executionSequence: [{ type: 'model', id: 'model-x' }],
  },
];
const inertMutation = { useMutation: () => ({ mutateAsync: async () => ({}), reset: () => undefined, isPending: false, error: null }) };
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      modelRouter: {
        queryModels: { invalidate },
        queryCustomModelSequence: {
          fetch: async ({ id }: { id: string }) => {
            loads.push(id);
            return [
              { type: 'model', id: 'model-x', credentialId: 'key-y' },
              { type: 'acp', id: 'acp-z' },
            ];
          },
        },
      },
      agentRouter: { queryAgents: { invalidate } },
      userSettingsRouter: { queryUserSettings: { invalidate } },
    }),
    modelRouter: {
      queryModels: { useQuery: () => ({ data: catalog, isLoading: false, isError: false }) },
      saveCustomModel: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: Record<string, unknown>) => {
            writes.push(input);
            return {};
          },
        }),
      },
      deleteModel: inertMutation,
      updateModel: inertMutation,
      syncAccountModels: inertMutation,
    },
    providerRouter: {
      queryProviders: {
        useQuery: () => ({
          data: [
            {
              id: 'provider',
              name: 'openai',
              credentials: [
                { id: 'key-y', name: 'Work', configured: true },
                { id: 'key-z', name: 'Personal', configured: true },
                { id: 'empty-key', name: 'Empty', configured: false },
              ],
            },
          ],
          isError: false,
        }),
      },
      syncAllModels: inertMutation,
    },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [{ id: 'acp-z', name: 'ACP Z' }], isError: false }) } },
    userSettingsRouter: { queryUserSettings: { useQuery: () => ({ data: {} }) } },
  },
}));
mock.module('@/client/lilka/features/console/views/AiView/LilkaFreeWizard', () => ({
  LilkaFreeWizard: () => <div data-testid="free-setup-wizard">Configuração facilitada Lilka Free</div>,
}));
mock.module('@/client/lilka/features/console/components/ConsoleCatalogGrid', () => ({ ConsoleCatalogGrid: () => <div data-testid="model-catalog" /> }));

async function mount(run: (root: HTMLDivElement, browser: Window) => Promise<void>, fullTab = false) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { CustomModelsSettings } = await import('@/client/lilka/features/console/views/SettingsView/tabs/CustomModelsSettings');
  const { ModelsTab } = await import('@/client/lilka/features/console/views/SettingsView/tabs/ModelsTab');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  writes.length = 0;
  loads.length = 0;
  try {
    await act(async () => app.render(fullTab ? <ModelsTab /> : <CustomModelsSettings />));
    await run(root, browser);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

async function click(root: ParentNode, label: string, position = 0) {
  const button = [...root.querySelectorAll('button')].filter((item) => item.textContent?.trim() === label)[position];
  expect(button).toBeDefined();
  await act(async () => button.click());
}
async function select(root: ParentNode, browser: Window, label: string, value: string) {
  const input = root.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
  expect(input).not.toBeNull();
  await act(async () => {
    input.value = value;
    input.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
}
async function name(root: ParentNode, browser: Window, value: string) {
  const input = root.querySelector<HTMLInputElement>('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new browser.Event('input', { bubbles: true }));
    input.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
}

it('creates and reorders a chain with the same model under distinct keys and an ACP', async () =>
  mount(async (root, browser) => {
    await click(root, 'Criar modelo');
    await name(root, browser, 'My route');
    await select(root, browser, 'Destino da etapa 1', 'model-x');
    await select(root, browser, 'Chave da etapa 1', 'key-y');
    const target = root.querySelector<HTMLSelectElement>('[aria-label="Destino da etapa 1"]')!;
    expect([...target.options].map((option) => option.value)).toEqual(['', 'model-x']);
    const keyOptions = root.querySelector<HTMLSelectElement>('[aria-label="Chave da etapa 1"]')!;
    expect([...keyOptions.options].find((option) => option.value === 'empty-key')?.disabled).toBe(false);
    await click(root, 'Adicionar etapa');
    await select(root, browser, 'Destino da etapa 2', 'model-x');
    await select(root, browser, 'Chave da etapa 2', 'key-z');
    await click(root, 'Adicionar etapa');
    await select(root, browser, 'Tipo da etapa 3', 'acp');
    await select(root, browser, 'Destino da etapa 3', 'acp-z');
    await click(root, 'Subir', 2);
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Tipo da etapa 2"]')?.value).toBe('acp');
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Chave da etapa 3"]')?.value).toBe('key-z');
    await click(root, 'Salvar modelo');
    expect(writes).toEqual([
      {
        name: 'My route',
        executionSequence: [
          { type: 'model', id: 'model-x', credentialId: 'key-y' },
          { type: 'acp', id: 'acp-z' },
          { type: 'model', id: 'model-x', credentialId: 'key-z' },
        ],
      },
    ]);
  }));

it('loads and edits the effective Lilka Free sequence while preserving its setup wizard', async () =>
  mount(async (root, browser) => {
    expect(root.querySelector('[data-testid="free-setup-wizard"]')).not.toBeNull();
    const freeCard = [...root.querySelectorAll('strong')].find((item) => item.textContent === 'Lilka Free')!.parentElement!.parentElement!;
    expect(freeCard.textContent).toContain('Seleção automática');
    expect([...freeCard.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Remover')).toBe(false);
    await click(freeCard, 'Editar');
    expect(loads).toEqual(['free']);
    const input = root.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('Lilka Free');
    expect(input.disabled).toBe(true);
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Destino da etapa 1"]')?.value).toBe('model-x');
    await select(root, browser, 'Chave da etapa 1', 'key-z');
    await click(root, 'Salvar modelo');
    expect(writes).toEqual([
      {
        id: 'free',
        name: 'Lilka Free',
        executionSequence: [
          { type: 'model', id: 'model-x', credentialId: 'key-z' },
          { type: 'acp', id: 'acp-z' },
        ],
      },
    ]);
    expect(root.querySelector('[data-testid="free-setup-wizard"]')).not.toBeNull();
  }, true));


it('keeps imported empty credential slots editable without switching to the primary key', async () =>
  mount(async (root, browser) => {
    await click(root, 'Criar modelo');
    await name(root, browser, 'Awaiting local key');
    await select(root, browser, 'Destino da etapa 1', 'model-x');
    await select(root, browser, 'Chave da etapa 1', 'empty-key');
    await click(root, 'Salvar modelo');
    expect(writes).toEqual([{ name: 'Awaiting local key', executionSequence: [{ type: 'model', id: 'model-x', credentialId: 'empty-key' }] }]);
  }));
