import { type ReactNode, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { trpc } from '@/client/lilka/service';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

type AuthFieldTarget = 'header' | 'query' | 'body';

type AuthFieldDraft = {
  id: string;
  target: AuthFieldTarget;
  name: string;
  value: string;
  prefix: string;
  configured: boolean;
};

type ProviderDraft = {
  name: string;
  baseUrl: string;
  apiKey: string;
  authFields: AuthFieldDraft[];
  billingMode: ProviderBillingMode;
};

const SYSTEM_PROVIDER_NAMES = new Set<string>(Object.values(ProviderName));

const emptyDraft = (): ProviderDraft => ({
  name: '',
  baseUrl: '',
  apiKey: '',
  authFields: [createAuthFieldDraft({ target: 'header', name: 'Authorization', value: '', prefix: 'Bearer ' })],
  billingMode: ProviderBillingMode.UNKNOWN,
});

const normalizeAuthFields = (fields: AuthFieldDraft[]) =>
  fields
    .filter((field) => field.name.trim() && field.value.trim())
    .map((field) => ({
      target: field.target,
      name: field.name.trim(),
      value: field.value,
      ...(field.prefix ? { prefix: field.prefix } : {}),
    }));

const normalizeEditedAuthFields = (fields: AuthFieldDraft[]) => {
  if (fields.some((field) => field.configured && !field.value.trim())) return undefined;
  const authFields = normalizeAuthFields(fields);
  return authFields.length ? authFields : undefined;
};

const createAuthFieldDraft = (field?: Partial<AuthFieldDraft>): AuthFieldDraft => ({
  id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
  target: field?.target ?? 'header',
  name: field?.name ?? '',
  value: field?.value ?? '',
  prefix: field?.prefix ?? '',
  configured: field?.configured ?? false,
});

const isSystemProvider = (name: string) => SYSTEM_PROVIDER_NAMES.has(name.toLowerCase());

const LOCAL_PROVIDER_NAMES = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm']);

const isLocalProvider = (name: string) => LOCAL_PROVIDER_NAMES.has(name.toLowerCase());

const providerHasAuth = (provider: { hasApiKey?: boolean; authFields?: Array<{ configured?: boolean }> | null }) =>
  Boolean(provider.hasApiKey || provider.authFields?.some((field) => field.configured));

const canTestProvider = (provider: { name: string; hasApiKey?: boolean; authFields?: Array<{ configured?: boolean }> | null }) =>
  providerHasAuth(provider) || isLocalProvider(provider.name);

export function ProvidersTab() {
  const utils = trpc.useUtils();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const create = trpc.providerRouter.createProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });
  const update = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });
  const remove = trpc.providerRouter.deleteProvider.useMutation({
    onSuccess: () => {
      void utils.providerRouter.queryProviders.invalidate();
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });
  const testProvider = trpc.providerRouter.testProvider.useMutation();

  const [draft, setDraft] = useState<ProviderDraft>(emptyDraft());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<ProviderDraft | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [pendingProviderDelete, setPendingProviderDelete] = useState<{ id: string; name: string } | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; error?: string | null; modelCount?: number }>>({});

  const saveNew = async () => {
    const authFields = normalizeAuthFields(draft.authFields);
    try {
      await create.mutateAsync({
        name: draft.name.trim(),
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim() ? draft.apiKey : undefined,
        authFields: (authFields.length ? authFields : undefined) as Parameters<typeof create.mutateAsync>[0]['authFields'],
        billingMode: draft.billingMode,
      });
      setDraft(emptyDraft());
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  const saveEdit = async (id: string) => {
    if (!editingDraft) return;
    try {
      await update.mutateAsync({
        id,
        name: editingDraft.name.trim(),
        baseUrl: editingDraft.baseUrl.trim(),
        apiKey: editingDraft.apiKey.trim() ? editingDraft.apiKey : undefined,
        authFields: normalizeEditedAuthFields(editingDraft.authFields) as Parameters<typeof update.mutateAsync>[0]['authFields'],
        billingMode: editingDraft.billingMode,
      });
      setEditingId(null);
      setEditingDraft(null);
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  const startEdit = (provider: NonNullable<typeof providers.data>[number]) => {
    setEditingId(provider.id);
    setEditingDraft({
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey: '',
      authFields:
        provider.authFields?.map((field) => ({
          id: createAuthFieldDraft().id,
          target: field.target,
          name: field.name,
          value: '',
          prefix: field.prefix ?? '',
          configured: field.configured,
        })) ?? [],
      billingMode: provider.billingMode,
    });
  };

  const canCreate = draft.name.trim() && draft.baseUrl.trim() && !create.isPending;
  const providerList = providers.data ?? [];

  const handleTestProvider = async (providerId: string) => {
    setTestingProviderId(providerId);
    try {
      const result = await testProvider.mutateAsync(providerId);
      setTestResults((current) => ({ ...current, [providerId]: result }));
    } catch (error) {
      setTestResults((current) => ({
        ...current,
        [providerId]: { ok: false, error: error instanceof Error ? error.message : 'Falha ao testar provider.' },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const providerGridItems: ConsoleCatalogGridItem[] = providerList.map((p) => {
    const hasAuth = providerHasAuth(p);
    const systemProvider = isSystemProvider(p.name);
    const showTest = canTestProvider(p);
    const isTesting = testingProviderId === p.id;
    const testResult = testResults[p.id];

    return {
      id: p.id,
      name: p.name,
      description: p.baseUrl,
      icon: 'Tool',
      badges: (
        <>
          <Chip tone={systemProvider ? 'default' : 'ok'}>{systemProvider ? 'sistema' : 'custom'}</Chip>
          {hasAuth ? <Chip tone="ok">auth configurada</Chip> : null}
          <Chip tone={p.billingMode === 'local' ? 'ok' : p.billingMode === 'metered' ? 'default' : 'info'}>
            {p.billingMode === 'local' ? 'local' : p.billingMode === 'metered' ? 'tarifado' : 'custo desconhecido'}
          </Chip>
        </>
      ),
      footer: (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {testResult ? (
            <InlineStatus tone={testResult.ok ? 'success' : 'error'} compact>
              {testResult.ok ? `${testResult.modelCount ?? 0} modelos` : (testResult.error ?? 'Falha ao testar provider. Tente novamente.')}
            </InlineStatus>
          ) : null}
          {showTest ? (
            <Button variant="default" size="sm" disabled={isTesting} onClick={() => void handleTestProvider(p.id)}>
              {isTesting ? 'Testando...' : 'Testar'}
            </Button>
          ) : null}
          <Button variant={hasAuth ? 'ghost' : 'default'} size="sm" onClick={() => startEdit(p)}>
            {hasAuth ? 'Editar' : 'Adicionar API key'}
          </Button>
          {systemProvider ? null : (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={`Excluir provider ${p.name}`}
              disabled={remove.isPending}
              onClick={() => setPendingProviderDelete({ id: p.id, name: p.name })}
            >
              <Icon name="Trash" size="sm" />
            </Button>
          )}
        </div>
      ),
    };
  });

  const editingProvider = editingId ? providerList.find((p) => p.id === editingId) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Providers</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
          Configure endpoints, chaves e campos de autenticação para providers nativos ou customizados.
        </div>
      </div>
      <ConfirmDialog
        isOpen={Boolean(pendingProviderDelete)}
        title="Excluir provider customizado"
        message={
          pendingProviderDelete
            ? `Excluir "${pendingProviderDelete.name}"? Modelos ou configurações ainda em uso bloqueiam a exclusão. Sem dependências, seus modelos e as credenciais locais serão apagados.`
            : ''
        }
        confirmLabel="Excluir provider"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() => pendingProviderDelete && remove.mutate(pendingProviderDelete.id, { onSuccess: () => setPendingProviderDelete(null) })}
        onCancel={() => {
          if (!remove.isPending) setPendingProviderDelete(null);
        }}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {providers.isLoading ? <InlineStatus compact>Carregando providers configurados.</InlineStatus> : null}
        {providers.isError ? (
          <EmptyState
            icon="Flag"
            title="Não foi possível carregar providers"
            description={providers.error?.message ?? 'Atualize a Console antes de criar, editar ou remover providers.'}
            tone="error"
            density="inline"
            role="alert"
          />
        ) : null}
        {!providers.isLoading && !providers.isError && providerList.length === 0 ? (
          <EmptyState
            icon="Tool"
            title="Nenhum provider configurado"
            description="Aguarde os providers nativos aparecerem quando o serviço local responder, ou crie um provider customizado abaixo."
            density="inline"
          />
        ) : null}

        {update.isPending ? <InlineStatus compact>Salvando alterações do provider.</InlineStatus> : null}
        {update.isError ? <InlineStatus tone="error">{update.error?.message ?? 'Não foi possível salvar o provider.'}</InlineStatus> : null}
        {remove.isPending ? <InlineStatus compact>Removendo provider customizado.</InlineStatus> : null}
        {remove.isError ? <InlineStatus tone="error">{remove.error?.message ?? 'Não foi possível remover o provider.'}</InlineStatus> : null}

        {!providers.isLoading && !providers.isError && providerList.length > 0 ? (
          <ConsoleCatalogGrid items={providerGridItems} searchPlaceholder="Buscar providers..." ariaLabel="Providers configurados" />
        ) : null}

        {editingProvider && editingDraft ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '10px 12px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 'var(--lk-r-sm)',
            }}
          >
            <ProviderForm
              draft={editingDraft}
              onChange={setEditingDraft}
              nameReadOnly={isSystemProvider(editingProvider.name)}
              title={`Editar provider · ${editingProvider.name}`}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingId(null);
                  setEditingDraft(null);
                }}
              >
                Cancelar
              </Button>
              <Button variant="primary" size="sm" disabled={update.isPending} onClick={() => void saveEdit(editingProvider.id)}>
                {update.isPending ? 'Salvando provider' : 'Salvar provider'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <ProviderForm draft={draft} onChange={setDraft} title="Novo provider customizado" />
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="primary" size="sm" disabled={!canCreate} onClick={() => void saveNew()} leftIcon={<Icon name="Plus" size="sm" />}>
            {create.isPending ? 'Criando provider' : 'Criar provider'}
          </Button>
        </div>
        {create.isPending ? <InlineStatus compact>Criando provider e atualizando a lista.</InlineStatus> : null}
        {create.isError ? <InlineStatus tone="error">{create.error?.message ?? 'Não foi possível criar o provider.'}</InlineStatus> : null}
      </div>
    </div>
  );
}

function ProviderForm({
  draft,
  onChange,
  title,
  nameReadOnly = false,
}: {
  draft: ProviderDraft;
  onChange: (draft: ProviderDraft) => void;
  title: string;
  nameReadOnly?: boolean;
}) {
  const setField = (field: keyof ProviderDraft, value: ProviderDraft[keyof ProviderDraft]) => onChange({ ...draft, [field]: value });
  const updateAuthField = (index: number, patch: Partial<AuthFieldDraft>) => {
    const next = draft.authFields.map((field, current) => (current === index ? { ...field, ...patch } : field));
    setField('authFields', next);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-sm)' }}>
      <div style={{ fontSize: 12, fontWeight: 600 }}>{title}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 8 }}>
        <Field label="Nome do provider" hint={nameReadOnly ? 'O nome identifica esta integração de sistema e permanece fixo.' : undefined}>
          <input
            aria-label="Nome do provider"
            placeholder="minha-api"
            readOnly={nameReadOnly}
            aria-required="true"
            value={draft.name}
            onChange={(e) => setField('name', e.target.value)}
            style={{ ...inputStyle, width: '100%', minWidth: 0 }}
          />
        </Field>
        <Field label="Base URL">
          <input
            aria-label="Base URL do provider"
            placeholder="https://host/v1"
            value={draft.baseUrl}
            onChange={(e) => setField('baseUrl', e.target.value)}
            style={{ ...inputStyle, width: '100%', minWidth: 0 }}
          />
        </Field>
        <Field label="Cobrança por tokens">
          <select
            aria-label="Cobrança por tokens"
            value={draft.billingMode}
            onChange={(e) => setField('billingMode', e.target.value as ProviderDraft['billingMode'])}
            style={{ ...inputStyle, width: '100%', minWidth: 0 }}
          >
            <option value="unknown">Desconhecida</option>
            <option value="local">Local, sem cobrança</option>
            <option value="metered">Tarifada</option>
          </select>
        </Field>
      </div>
      <Field label="API key padrão" hint="Opcional. Use quando o provider aceita Authorization: Bearer.">
        <input
          type="password"
          aria-label="API key padrão"
          placeholder="Cole a chave ou deixe em branco"
          value={draft.apiKey}
          onChange={(e) => setField('apiKey', e.target.value)}
          style={{ ...inputStyle, width: '100%', minWidth: 0 }}
        />
      </Field>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Campos de autenticação</div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => setField('authFields', [...draft.authFields, createAuthFieldDraft()])}
          >
            Adicionar campo
          </Button>
        </div>
        {draft.authFields.some((field) => field.configured) ? (
          <InlineStatus compact>Campos já configurados ficam preservados quando o valor secreto permanece em branco.</InlineStatus>
        ) : null}
        {draft.authFields.map((field, index) => (
          <div
            key={field.id}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 132px), 1fr)) auto',
              gap: 6,
              alignItems: 'end',
              minWidth: 0,
            }}
          >
            <Field label="Destino">
              <select
                aria-label="Destino do campo de autenticação"
                value={field.target}
                onChange={(e) => updateAuthField(index, { target: e.target.value as AuthFieldTarget })}
                style={{ ...inputStyle, width: '100%', minWidth: 0 }}
              >
                <option value="header">Header</option>
                <option value="query">Query</option>
                <option value="body">Body</option>
              </select>
            </Field>
            <Field label="Nome do campo">
              <input
                aria-label="Nome do campo de autenticação"
                placeholder="Authorization"
                value={field.name}
                onChange={(e) => updateAuthField(index, { name: e.target.value })}
                style={{ ...inputStyle, width: '100%', minWidth: 0 }}
              />
            </Field>
            <Field label="Prefixo">
              <input
                aria-label="Prefixo do campo de autenticação"
                placeholder="Bearer "
                value={field.prefix}
                onChange={(e) => updateAuthField(index, { prefix: e.target.value })}
                style={{ ...inputStyle, width: '100%', minWidth: 0 }}
              />
            </Field>
            <Field label="Valor secreto">
              <input
                type="password"
                aria-label="Valor secreto do campo de autenticação"
                placeholder={field.configured ? 'Em branco preserva o valor salvo' : 'Cole o valor secreto'}
                value={field.value}
                onChange={(e) => updateAuthField(index, { value: e.target.value })}
                style={{ ...inputStyle, width: '100%', minWidth: 0 }}
              />
            </Field>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label="Remover campo de autenticação"
              onClick={() =>
                setField(
                  'authFields',
                  draft.authFields.filter((_, current) => current !== index),
                )
              }
            >
              <Icon name="X" size="sm" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{label}</span>
      {children}
      {hint ? <span style={{ fontSize: 10.5, lineHeight: 1.35, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>{hint}</span> : null}
    </div>
  );
}
