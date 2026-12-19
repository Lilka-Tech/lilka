import { afterEach, describe, expect, it } from 'bun:test';
import { setUiLanguage, UI_LANGUAGE } from '@/client/lilka/i18n';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../../../harnesses/client-dom.harness';

function createBaseCatalog() {
  return [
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
}

function createBaseProviders() {
  return [
    {
      id: 'provider',
      name: 'openai',
      credentials: [
        { id: 'key-y', name: 'Work', configured: true },
        { id: 'key-z', name: 'Personal', configured: true },
        { id: 'empty-key', name: 'Empty', configured: false },
      ],
    },
  ];
}

describe('CustomModelsSettings and ModelsTab', () => {
  useClientDom();

  const previousLanguage = UI_LANGUAGE;
  afterEach(() => {
    setUiLanguage(previousLanguage);
  });

  async function mountSettings(
    options: {
      fullTab?: boolean;
      catalog?: ReturnType<typeof createBaseCatalog>;
      freeConfigured?: boolean;
      writes?: Array<Record<string, unknown>>;
      loads?: string[];
    } = {},
  ) {
    setUiLanguage('pt');
    const catalog = options.catalog ?? createBaseCatalog();
    const writes = options.writes ?? [];
    const loads = options.loads ?? [];
    const freeConfigured = options.freeConfigured ?? true;

    const trpcHandlers: TrpcHandlerMap = {
      'freeSetupRouter.describeFreeSetup': () => ({
        apiKeys: [
          { provider: 'kilo-gateway', displayName: 'Kilo Gateway', keyCreationUrl: 'https://kilo.ai', configured: freeConfigured, keyless: true },
          { provider: 'groq', displayName: 'Groq', keyCreationUrl: 'https://console.groq.com/keys', configured: false },
        ],
      }),
      'modelRouter.queryModels': () => catalog,
      'modelRouter.queryCustomModelSequence': ({ id }: { id: string }) => {
        loads.push(id);
        return [
          { type: 'model', id: 'model-x', credentialId: 'key-y' },
          { type: 'model', id: 'model-x', credentialId: 'key-z' },
        ];
      },
      'modelRouter.saveCustomModel': (input: Record<string, unknown>) => {
        writes.push(input);
        return {};
      },
      'modelRouter.deleteModel': () => ({}),
      'modelRouter.createModel': () => ({}),
      'modelRouter.updateModel': () => ({}),
      'modelRouter.syncAccountModels': () => ({}),
      'providerRouter.queryProviders': () => createBaseProviders(),
      'providerRouter.syncAllModels': () => ({}),
      'userSettingsRouter.queryUserSettings': () => ({}),
      'agentRouter.queryAgents': () => [],
    };

    const [{ CustomModelsSettings }, { ModelsTab }] = await Promise.all([
      import('@/client/lilka/features/console/views/SettingsView/tabs/CustomModelsSettings'),
      import('@/client/lilka/features/console/views/SettingsView/tabs/ModelsTab'),
    ]);

    const view = await renderWithProviders(options.fullTab ? <ModelsTab /> : <CustomModelsSettings />, {
      trpcHandlers,
      strictTrpc: false,
    });
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Criar modelo');
      expect(view.container.textContent).toContain('Existing route');
    });
    return { view, writes, loads };
  }

  async function clickButton(root: ParentNode, label: string, view: Awaited<ReturnType<typeof renderWithProviders>>, position = 0) {
    const button = [...root.querySelectorAll('button')].filter((item) => item.textContent?.trim() === label)[position];
    expect(button).toBeDefined();
    await view.click(button!);
  }

  async function selectOption(root: ParentNode, label: string, value: string, view: Awaited<ReturnType<typeof renderWithProviders>>) {
    const input = root.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`);
    expect(input).not.toBeNull();
    await view.type(input!, value);
  }

  it('shows the built-in Lilka Free model only after setup and keeps one custom model entry', async () => {
    setUiLanguage('en');
    let configured = false;
    const { CustomModelsSettings } = await import('@/client/lilka/features/console/views/SettingsView/tabs/CustomModelsSettings');
    const trpcHandlers: TrpcHandlerMap = {
      'freeSetupRouter.describeFreeSetup': () => ({
        apiKeys: [{ provider: 'kilo-gateway', displayName: 'Kilo Gateway', keyCreationUrl: 'https://kilo.ai', configured, keyless: true }],
      }),
      'modelRouter.queryModels': () => [
        { id: 'free', name: 'Lilka Free', provider: { name: 'custom-models' } },
        { id: 'other', name: 'My sequence', executionSequence: [], provider: { name: 'custom-models' } },
      ],
      'providerRouter.queryProviders': () => [],
    };

    const view = await renderWithProviders(<CustomModelsSettings />, { trpcHandlers, strictTrpc: false });
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('My sequence');
    });
    expect(view.container.textContent).not.toContain('Lilka Free');

    configured = true;
    await view.queryClient.invalidateQueries();
    await view.waitFor(() => {
      expect(view.container.textContent?.match(/Lilka Free/g)).toHaveLength(1);
    });
    expect(view.container.textContent).not.toContain('Manage connections');
  });

  it('creates and reorders an HTTP-only chain with distinct keys and exposes no ACP step option', async () => {
    const { view, writes } = await mountSettings();
    const root = view.container;

    await clickButton(root, 'Criar modelo', view);
    await view.type(root.querySelector<HTMLInputElement>('input')!, 'My route');
    expect(root.querySelector('[aria-label="Tipo da etapa 1"]')).toBeNull();
    expect(root.textContent).not.toContain('Conexão ACP');
    await selectOption(root, 'Destino da etapa 1', 'model-x', view);
    await selectOption(root, 'Chave da etapa 1', 'key-y', view);

    const target = root.querySelector<HTMLSelectElement>('[aria-label="Destino da etapa 1"]')!;
    expect([...target.options].map((option) => option.value)).toEqual(['', 'model-x']);
    const keyOptions = root.querySelector<HTMLSelectElement>('[aria-label="Chave da etapa 1"]')!;
    expect([...keyOptions.options].find((option) => option.value === 'empty-key')?.disabled).toBe(false);

    await clickButton(root, 'Adicionar etapa', view);
    await selectOption(root, 'Destino da etapa 2', 'model-x', view);
    await selectOption(root, 'Chave da etapa 2', 'key-z', view);
    await clickButton(root, 'Subir', view, 1);

    expect(root.querySelector<HTMLSelectElement>('[aria-label="Chave da etapa 1"]')?.value).toBe('key-z');
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Chave da etapa 2"]')?.value).toBe('key-y');

    await clickButton(root, 'Salvar modelo', view);
    await view.waitFor(() => {
      expect(writes).toEqual([
        {
          name: 'My route',
          executionSequence: [
            { type: 'model', id: 'model-x', credentialId: 'key-z' },
            { type: 'model', id: 'model-x', credentialId: 'key-y' },
          ],
        },
      ]);
    });
  });

  it('always exposes the Lilka Free HTTP provider help/setup button on the row and inside its editor', async () => {
    const { view, writes, loads } = await mountSettings({ fullTab: true });
    const root = view.container;

    await view.waitFor(() => {
      const freeHeading = [...root.querySelectorAll('strong')].find((item) => item.textContent === 'Lilka Free');
      expect(freeHeading).toBeDefined();
    });

    const freeCard = [...root.querySelectorAll('strong')].find((item) => item.textContent === 'Lilka Free')!.parentElement!.parentElement!;
    expect(freeCard.textContent).toContain('Seleção automática');
    expect(freeCard.textContent).toContain('1/2 ativos');
    expect([...freeCard.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Remover')).toBe(false);

    await clickButton(freeCard, 'Configurar provedores', view);
    await view.waitFor(() => {
      const dialog = document.body.querySelector('dialog[open]');
      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain('Kilo Gateway');
      expect(dialog?.textContent).toContain('Groq');
      expect(dialog?.textContent).not.toContain('Agentes ACP');
    });
    const closeDialogBtn = document.body.querySelector<HTMLButtonElement>('dialog[open] button[aria-label]');
    if (closeDialogBtn) await view.click(closeDialogBtn);

    await clickButton(freeCard, 'Editar', view);
    await view.waitFor(() => {
      expect(loads).toEqual(['free']);
      expect(root.querySelector<HTMLSelectElement>('[aria-label="Destino da etapa 1"]')?.value).toBe('model-x');
    });

    const input = root.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('Lilka Free');
    expect(input.disabled).toBe(true);
    expect([...root.querySelectorAll('button')].filter((button) => button.textContent?.trim() === 'Configurar provedores').length).toBeGreaterThanOrEqual(2);

    await selectOption(root, 'Chave da etapa 1', 'key-z', view);
    await clickButton(root, 'Salvar modelo', view);
    await view.waitFor(() => {
      expect(writes).toEqual([
        {
          id: 'free',
          name: 'Lilka Free',
          executionSequence: [
            { type: 'model', id: 'model-x', credentialId: 'key-z' },
            { type: 'model', id: 'model-x', credentialId: 'key-z' },
          ],
        },
      ]);
    });
  });

  it('keeps imported empty credential slots editable without switching to the primary key', async () => {
    const { view, writes } = await mountSettings();
    const root = view.container;

    await clickButton(root, 'Criar modelo', view);
    await view.type(root.querySelector<HTMLInputElement>('input')!, 'Awaiting local key');
    await selectOption(root, 'Destino da etapa 1', 'model-x', view);
    await selectOption(root, 'Chave da etapa 1', 'empty-key', view);
    await clickButton(root, 'Salvar modelo', view);

    await view.waitFor(() => {
      expect(writes).toEqual([{ name: 'Awaiting local key', executionSequence: [{ type: 'model', id: 'model-x', credentialId: 'empty-key' }] }]);
    });
  });

  it('creates multiple independent routers with System 1 confined to the decision role', async () => {
    const { view, writes } = await mountSettings();
    const root = view.container;

    for (const routerName of ['Fast answers', 'Careful answers']) {
      await clickButton(root, 'Criar modelo', view);
      await view.type(root.querySelector<HTMLInputElement>('input')!, routerName);
      await selectOption(root, 'Tipo de modelo', 'router', view);
      expect(root.textContent).toContain('A cada interação');
      expect(root.querySelector('[aria-label="Tipo da etapa 1"]')).toBeNull();

      const candidate = root.querySelector<HTMLSelectElement>('[aria-label="Participante 1"]')!;
      expect([...candidate.options].map((option) => option.value)).toEqual(['', 'model-x']);
      const decision = root.querySelector<HTMLSelectElement>('[aria-label="Modelo decisor"]')!;
      expect([...decision.options].map((option) => option.value)).toEqual(['', 'model-x', 'choice']);

      await selectOption(root, 'Participante 1', 'model-x', view);
      await selectOption(root, 'Conexão de Participante 1', 'key-y', view);
      await selectOption(root, 'Participante 2', 'model-x', view);
      await selectOption(root, 'Conexão de Participante 2', 'key-z', view);
      await selectOption(root, 'Modelo decisor', 'choice', view);
      await clickButton(root, 'Salvar modelo', view);
      await view.waitFor(() => {
        expect(root.querySelector('[aria-label="Modelo decisor"]')).toBeNull();
      });
    }

    expect(writes).toHaveLength(2);
    expect(writes.map((write) => write.name)).toEqual(['Fast answers', 'Careful answers']);
    expect(writes[0]).toMatchObject({
      routerConfig: {
        version: 1,
        mode: 'select',
        decisionModel: { type: 'model', id: 'choice' },
        candidates: [
          { type: 'model', id: 'model-x', credentialId: 'key-y' },
          { type: 'model', id: 'model-x', credentialId: 'key-z' },
        ],
      },
    });
    expect(writes[0]).not.toHaveProperty('executionSequence');
  });

  it('requires a generative synthesizer for automatic and synthesis modes and rejects duplicate participants', async () => {
    const { view, writes } = await mountSettings();
    const root = view.container;

    await clickButton(root, 'Criar modelo', view);
    await view.type(root.querySelector<HTMLInputElement>('input')!, 'Combined');
    await selectOption(root, 'Tipo de modelo', 'router', view);
    await selectOption(root, 'Participante 1', 'model-x', view);
    await selectOption(root, 'Participante 2', 'model-x', view);
    await selectOption(root, 'Modelo decisor', 'choice', view);

    const saveButton = () => [...root.querySelectorAll('button')].find((button) => button.textContent === 'Salvar modelo')!;
    expect(saveButton().disabled).toBe(true);

    await selectOption(root, 'Conexão de Participante 2', 'key-z', view);
    expect(saveButton().disabled).toBe(false);

    await selectOption(root, 'Resposta final', 'auto', view);
    expect(saveButton().disabled).toBe(true);

    const synthesis = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de síntese"]')!;
    expect([...synthesis.options].map((option) => option.value)).toEqual(['', 'model-x']);
    await selectOption(root, 'Modelo de síntese', 'model-x', view);
    expect(saveButton().disabled).toBe(false);

    await clickButton(root, 'Salvar modelo', view);
    await view.waitFor(() => {
      expect(writes[0]).toMatchObject({ routerConfig: { mode: 'auto', synthesisModel: { type: 'model', id: 'model-x' } } });
    });
  });

  it('edits saved router configuration directly and preserves its decision model and connection', async () => {
    const catalog = createBaseCatalog();
    const existing = catalog.find((model) => model.id === 'custom')!;
    Object.assign(existing, {
      routerConfig: {
        version: 1,
        candidates: [{ type: 'model', id: 'model-x', credentialId: 'key-y' }],
        decisionModel: { type: 'model', id: 'choice' },
        mode: 'select',
        timeoutMs: 5000,
        decisionTimeoutMs: 1000,
        maxOutputTokens: 256,
        criteria: 'Be accurate',
      },
    });

    const { view, writes, loads } = await mountSettings({ catalog });
    const root = view.container;

    const card = [...root.querySelectorAll('strong')].find((node) => node.textContent === 'Existing route')!.parentElement!.parentElement!;
    expect(card.textContent).toContain('Router · 1 participantes');
    await clickButton(card, 'Editar', view);

    expect(loads).toEqual([]);
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Tipo de modelo"]')?.value).toBe('router');
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Modelo decisor"]')?.value).toBe('choice');
    expect(root.querySelector('[aria-label="Conexão de Modelo decisor"]')).toBeNull();
    expect(root.textContent).toContain('Usa a conexão própria do modelo System 1.');

    await view.type(root.querySelector<HTMLInputElement>('input')!, 'Updated router');
    await clickButton(root, 'Salvar modelo', view);
    await view.waitFor(() => {
      expect(writes[0]).toMatchObject({
        id: 'custom',
        name: 'Updated router',
        routerConfig: { decisionModel: { type: 'model', id: 'choice' }, timeoutMs: 5000 },
      });
    });
  });
});
