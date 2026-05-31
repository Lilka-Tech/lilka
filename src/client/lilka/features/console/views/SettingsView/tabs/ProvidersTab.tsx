// @ts-nocheck
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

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
};

const SYSTEM_PROVIDER_NAMES = new Set([
  'opencode',
  'openrouter',
  'openai',
  'anthropic',
  'google',
  'together',
  'replicate',
  'groq',
  'mistral',
  'cohere',
  'huggingface',
  'ollama',
  'lmstudio',
  'llamacpp',
  'vllm',
  'grok',
  'deepseek',
  'perplexity',
  'fireworks',
  'cerebras',
  'sambanova',
]);

const emptyDraft = (): ProviderDraft => ({
  name: '',
  baseUrl: '',
  apiKey: '',
  authFields: [createAuthFieldDraft({ target: 'header', name: 'Authorization', value: '', prefix: 'Bearer ' })],
});

const normalizeAuthFields = (fields: AuthFieldDraft[]) =>
  fields
    .filter((field) => field.name.trim() && field.value.trim())
    .map((field) => ({
      target: field.target,
      name: field.name.trim(),
      value: field.value,
      prefix: field.prefix || undefined,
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

  const [draft, setDraft] = useState<ProviderDraft>(emptyDraft());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<ProviderDraft | null>(null);

  const saveNew = async () => {
    const authFields = normalizeAuthFields(draft.authFields);
    await create.mutateAsync({
      name: draft.name.trim(),
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim() ? draft.apiKey : undefined,
      authFields: authFields.length ? authFields : undefined,
    });
    setDraft(emptyDraft());
  };

  const saveEdit = async (id: string) => {
    if (!editingDraft) return;
    await update.mutateAsync({
      id,
      name: editingDraft.name.trim(),
      baseUrl: editingDraft.baseUrl.trim(),
      apiKey: editingDraft.apiKey.trim() ? editingDraft.apiKey : undefined,
      authFields: normalizeEditedAuthFields(editingDraft.authFields),
    });
    setEditingId(null);
    setEditingDraft(null);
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
    });
  };

  const canCreate = draft.name.trim() && draft.baseUrl.trim() && !create.isPending;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Providers</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Credenciais e endpoints para providers nativos ou custom.</div>
      </div>

      <ProviderForm draft={draft} onChange={setDraft} title="Novo provider custom" />
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button variant="primary" size="sm" disabled={!canCreate} onClick={saveNew} leftIcon={<Icon name="Plus" size="sm" />}>
          Criar provider
        </Button>
      </div>

      {(providers.data ?? []).map((p) => {
        const isEditing = editingId === p.id && editingDraft;
        const hasAuth = Boolean(p.hasApiKey || p.authFields?.some((field) => field.configured));
        const systemProvider = isSystemProvider(p.name);
        return (
          <div
            key={p.id}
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Icon name="Tool" size="sm" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 500 }}>{p.name}</div>
                <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                  {p.baseUrl}
                </div>
              </div>
              <Chip tone={systemProvider ? 'default' : 'ok'}>{systemProvider ? 'sistema' : 'custom'}</Chip>
              <Chip tone={hasAuth ? 'ok' : 'default'}>{hasAuth ? 'auth configurada' : 'sem auth'}</Chip>
              <Button variant="default" size="sm" onClick={() => startEdit(p)}>
                Editar
              </Button>
              {systemProvider ? null : (
                <Button variant="ghost" size="sm" iconOnly aria-label="Remover provider custom" disabled={remove.isPending} onClick={() => remove.mutate(p.id)}>
                  <Icon name="Trash" size="sm" />
                </Button>
              )}
            </div>

            {isEditing ? (
              <>
                <ProviderForm draft={editingDraft} onChange={setEditingDraft} title="Editar provider" />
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
                  <Button variant="primary" size="sm" disabled={update.isPending} onClick={() => saveEdit(p.id)}>
                    Salvar
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        );
      })}

      {providers.isLoading ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando...</div> : null}
    </div>
  );
}

function ProviderForm({ draft, onChange, title }: { draft: ProviderDraft; onChange: (draft: ProviderDraft) => void; title: string }) {
  const setField = (field: keyof ProviderDraft, value: ProviderDraft[keyof ProviderDraft]) => onChange({ ...draft, [field]: value });
  const updateAuthField = (index: number, patch: Partial<AuthFieldDraft>) => {
    const next = draft.authFields.map((field, current) => (current === index ? { ...field, ...patch } : field));
    setField('authFields', next);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-sm)' }}>
      <div style={{ fontSize: 12, fontWeight: 600 }}>{title}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 8 }}>
        <input placeholder="nome: minha-api" value={draft.name} onChange={(e) => setField('name', e.target.value)} style={inputStyle} />
        <input placeholder="base URL: https://host/v1" value={draft.baseUrl} onChange={(e) => setField('baseUrl', e.target.value)} style={inputStyle} />
      </div>
      <input
        type="password"
        placeholder="apiKey fallback (Authorization: Bearer ...)"
        value={draft.apiKey}
        onChange={(e) => setField('apiKey', e.target.value)}
        style={inputStyle}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {draft.authFields.map((field, index) => (
          <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '92px 1fr 1fr 1fr 30px', gap: 6 }}>
            <select value={field.target} onChange={(e) => updateAuthField(index, { target: e.target.value as AuthFieldTarget })} style={inputStyle}>
              <option value="header">header</option>
              <option value="query">query</option>
              <option value="body">body</option>
            </select>
            <input placeholder="campo" value={field.name} onChange={(e) => updateAuthField(index, { name: e.target.value })} style={inputStyle} />
            <input placeholder="prefixo" value={field.prefix} onChange={(e) => updateAuthField(index, { prefix: e.target.value })} style={inputStyle} />
            <input
              type="password"
              placeholder={field.configured ? 'configurado' : 'valor'}
              value={field.value}
              onChange={(e) => updateAuthField(index, { value: e.target.value })}
              style={inputStyle}
            />
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label="Remover campo"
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
        <div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => setField('authFields', [...draft.authFields, createAuthFieldDraft()])}
          >
            Campo de auth
          </Button>
        </div>
      </div>
    </div>
  );
}
