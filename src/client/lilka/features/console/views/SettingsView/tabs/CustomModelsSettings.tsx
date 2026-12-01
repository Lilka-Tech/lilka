import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import { isCustomModelStepEligible } from './custom-model-options';
import { isRouterDraftValid, RouterModelEditor } from './RouterModelEditor';
import { createRouterConfig, type RouterConfig } from './router-model-options';

type Step = { type: 'model' | 'acp'; id: string; credentialId?: string };
type CustomModel = {
  provider?: { name: string } | null;
  id: string;
  name: string;
  executionSequence?: Step[] | null;
  routerConfig?: RouterConfig | null;
};
type Provider = {
  id: string;
  name: string;
  credentials?: { id: string; name: string; configured: boolean }[];
};
type CatalogModel = {
  id: string;
  name: string;
  interactionKind?: string;
  executionSequence?: Step[] | null;
  routerConfig?: RouterConfig | null;
  provider?: Provider | null;
};

export function CustomModelsSettings() {
  const utils = trpc.useUtils();
  const freeSetup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const models = trpc.modelRouter.queryModels.useQuery();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const acps = trpc.acpRouter.queryAcpProviders.useQuery();
  const [draft, setDraft] = useState<{
    id?: string;
    name: string;
    executionSequence: Step[];
    strategy?: 'sequence' | 'router';
    routerConfig?: RouterConfig;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingEditor, setLoadingEditor] = useState(false);
  const refresh = async () => {
    await Promise.all([utils.modelRouter.queryModels.invalidate(), utils.agentRouter.queryAgents.invalidate()]);
  };
  const saveModel = trpc.modelRouter.saveCustomModel.useMutation();
  const remove = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: async () => {
      setPendingDelete(null);
      await refresh();
    },
  });
  const busy = saveModel.isPending || loadingEditor;
  const customList = ((models.data ?? []) as unknown as CatalogModel[]).filter(
    (model) => (model.provider?.name === 'custom-models' || isLilkaFreeModel(model)) && (!isLilkaFreeModel(model) || isLilkaFreeConfigured(freeSetup.data)),
  ) as CustomModel[];
  const customIds = new Set(customList.map((model) => model.id));
  const catalog = ((models.data ?? []) as unknown as CatalogModel[]).filter((model) => isCustomModelStepEligible(model) && !customIds.has(model.id));
  const providerList = (providers.data ?? []) as unknown as Provider[];
  const acpList = (acps.data ?? []) as unknown as {
    id: string;
    name: string;
  }[];
  const changeStep = (index: number, step: Step) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          executionSequence: current.executionSequence.map((entry, position) => (position === index ? step : entry)),
        },
    );
  const moveStep = (index: number, offset: number) =>
    setDraft((current) => {
      if (!current) return current;
      const next = [...current.executionSequence];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return { ...current, executionSequence: next };
    });
  const allModels = (models.data ?? []) as unknown as CatalogModel[];
  const valid =
    draft?.strategy === 'router'
      ? Boolean(draft.name.trim() && draft.routerConfig && isRouterDraftValid(draft.routerConfig, allModels, providerList))
      : Boolean(
          draft?.name.trim() &&
            draft.executionSequence.length &&
            draft.executionSequence.every((step) => {
              if (!step.id) return false;
              if (step.type === 'acp') return acpList.some((acp) => acp.id === step.id);
              const model = catalog.find((entry) => entry.id === step.id);
              if (!model) return false;
              return (
                !step.credentialId ||
                providerList.find((provider) => provider.id === model.provider?.id)?.credentials?.some((credential) => credential.id === step.credentialId)
              );
            }),
        );
  const save = async () => {
    if (!draft || !valid) return;
    setError(null);
    try {
      const payload = {
        name: draft.name.trim(),
        ...(draft.strategy === 'router'
          ? { routerConfig: draft.routerConfig }
          : { executionSequence: draft.executionSequence, ...(customList.find((model) => model.id === draft.id)?.routerConfig ? { routerConfig: null } : {}) }),
      };
      await saveModel.mutateAsync({
        ...payload,
        ...(draft.id ? { id: draft.id } : {}),
      });
      setDraft(null);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível salvar o modelo.');
    }
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label={uiText('settings.customModels.title')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <strong>{uiText('settings.customModels.title')}</strong>
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('settings.customModels.description')}</div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setError(null);
            setDraft({
              name: '',
              executionSequence: [{ type: 'model', id: '' }],
            });
          }}
          disabled={busy}
        >
          {uiText('settings.customModels.create')}
        </Button>
      </div>
      {models.isError ? <InlineStatus tone="error">{models.error.message}</InlineStatus> : null}
      {models.isLoading ? (
        <div>{uiText('settings.customModels.loading')}</div>
      ) : customList.length === 0 ? (
        <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('settings.customModels.empty')}</div>
      ) : (
        customList.map((model) => (
          <div
            key={model.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: 10,
              border: '1px solid var(--lk-border)',
              borderRadius: 'var(--lk-r-sm)',
            }}
          >
            <div style={{ flex: 1 }}>
              <strong>{model.name}</strong>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
                {isLilkaFreeModel(model) && !model.executionSequence?.length
                  ? 'Seleção automática de recursos gratuitos. Edite para definir sua própria sequência.'
                  : null}
                {model.routerConfig
                  ? `Router · ${model.routerConfig.candidates.length} participantes · ${model.routerConfig.mode === 'select' ? 'seleção' : model.routerConfig.mode === 'synthesize' ? 'síntese' : 'seleção ou síntese'}`
                  : null}
                {!model.routerConfig &&
                  model.executionSequence
                    ?.map((step) => {
                      if (step.type === 'acp') return acpList.find((acp) => acp.id === step.id)?.name ?? 'ACP indisponível';
                      const target = catalog.find((entry) => entry.id === step.id);
                      const credential = providerList
                        .find((provider) => provider.id === target?.provider?.id)
                        ?.credentials?.find((entry) => entry.id === step.credentialId);
                      return `${target?.name ?? 'Modelo indisponível'} (${step.credentialId ? (credential?.name ?? 'chave indisponível') : 'chave principal'})`;
                    })
                    .join(' → ')}
              </div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                setError(null);
                setLoadingEditor(true);
                try {
                  if (model.routerConfig) {
                    setDraft({ id: model.id, name: model.name, executionSequence: [], strategy: 'router', routerConfig: structuredClone(model.routerConfig) });
                    return;
                  }
                  const sequence = await utils.modelRouter.queryCustomModelSequence.fetch({
                    id: model.id,
                  });
                  setDraft({
                    id: model.id,
                    name: model.name,
                    executionSequence: (sequence as unknown as Step[]).map((step) => ({ ...step })),
                  });
                } catch (failure) {
                  setError(failure instanceof Error ? failure.message : 'Não foi possível carregar a sequência.');
                } finally {
                  setLoadingEditor(false);
                }
              }}
            >
              {uiText('common.edit')}
            </Button>
            {!isLilkaFreeModel(model) ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  remove.reset();
                  setPendingDelete(model);
                }}
              >
                {uiText('common.remove')}
              </Button>
            ) : null}
          </div>
        ))
      )}
      {error && !draft ? <InlineStatus tone="error">{error}</InlineStatus> : null}
      {draft ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: 12,
            background: 'var(--lk-bg-2)',
            border: '1px solid var(--lk-border)',
            borderRadius: 'var(--lk-r-sm)',
          }}
        >
          <label>
            {uiText('settings.customModels.nameLabel')}
            <input
              className={INPUT_CLASS}
              value={draft.name}
              disabled={busy || customList.some((model) => model.id === draft.id && isLilkaFreeModel(model))}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            {uiText('settings.customModels.typeLabel')}
            <select
              className={INPUT_CLASS}
              aria-label={uiText('settings.customModels.typeLabel')}
              value={draft.strategy ?? 'sequence'}
              disabled={busy || customList.some((model) => model.id === draft.id && isLilkaFreeModel(model))}
              onChange={(event) =>
                setDraft({ ...draft, strategy: event.target.value as 'sequence' | 'router', routerConfig: draft.routerConfig ?? createRouterConfig() })
              }
            >
              <option value="sequence">{uiText('settings.customModels.type.sequence')}</option>
              <option value="router">{uiText('settings.customModels.type.router')}</option>
            </select>
          </label>
          {draft.strategy === 'router' && draft.routerConfig ? (
            <RouterModelEditor
              config={draft.routerConfig}
              models={allModels}
              providers={providerList}
              disabled={busy}
              onChange={(routerConfig) => setDraft({ ...draft, routerConfig })}
            />
          ) : null}
          {draft.strategy !== 'router' &&
            draft.executionSequence.map((step, index) => {
              const selectedModel = catalog.find((model) => model.id === step.id);
              const provider = providerList.find((item) => item.id === selectedModel?.provider?.id);
              const credentials = provider?.credentials ?? [];
              return (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: Rows contain controlled inputs and intentionally retain focus by sequence position.
                  key={index}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: 12 }}>{index === 0 ? '1. Principal' : `${index + 1}. Alternativa`}</span>
                  <select
                    className={INPUT_CLASS}
                    style={{ width: 'auto' }}
                    aria-label={`Tipo da etapa ${index + 1}`}
                    value={step.type}
                    disabled={busy}
                    onChange={(event) =>
                      changeStep(index, {
                        type: event.target.value as Step['type'],
                        id: '',
                      })
                    }
                  >
                    <option value="model">{uiText('settings.customModels.step.model')}</option>
                    <option value="acp">{uiText('settings.customModels.step.acp')}</option>
                  </select>
                  <select
                    className={INPUT_CLASS}
                    style={{ flex: 1, minWidth: 180 }}
                    aria-label={`Destino da etapa ${index + 1}`}
                    value={step.id}
                    disabled={busy}
                    onChange={(event) =>
                      changeStep(index, {
                        type: step.type,
                        id: event.target.value,
                      })
                    }
                  >
                    <option value="">{uiText('settings.customModels.step.select')}</option>
                    {step.id && !(step.type === 'model' ? catalog : acpList).some((entry) => entry.id === step.id) ? (
                      <option value={step.id}>{uiText('settings.customModels.step.destinationUnavailable')}</option>
                    ) : null}
                    {step.type === 'model'
                      ? catalog.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.provider?.name} · {model.name}
                          </option>
                        ))
                      : acpList.map((acp) => (
                          <option key={acp.id} value={acp.id}>
                            {acp.name}
                          </option>
                        ))}
                  </select>
                  {step.type === 'model' ? (
                    <select
                      className={INPUT_CLASS}
                      style={{ width: 'auto' }}
                      aria-label={`Chave da etapa ${index + 1}`}
                      value={step.credentialId ?? ''}
                      disabled={busy || !step.id}
                      onChange={(event) =>
                        changeStep(index, {
                          ...step,
                          credentialId: event.target.value || undefined,
                        })
                      }
                    >
                      <option value="">{uiText('settings.router.primaryKey')}</option>
                      {step.credentialId && !credentials.some((credential) => credential.id === step.credentialId) ? (
                        <option value={step.credentialId}>{uiText('settings.customModels.step.keyUnavailable')}</option>
                      ) : null}
                      {credentials.map((credential) => (
                        <option key={credential.id} value={credential.id}>
                          {credential.name}
                          {credential.configured ? '' : ' (não configurada)'}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <Button size="sm" variant="ghost" disabled={busy || index === 0} onClick={() => moveStep(index, -1)}>
                    {uiText('common.moveUp')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy || index === draft.executionSequence.length - 1} onClick={() => moveStep(index, 1)}>
                    {uiText('common.moveDown')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        executionSequence: draft.executionSequence.filter((_, position) => position !== index),
                      })
                    }
                  >
                    {uiText('settings.customModels.step.remove')}
                  </Button>
                </div>
              );
            })}
          {models.isError || providers.isError || (draft.strategy !== 'router' && acps.isError) ? (
            <InlineStatus tone="error">{uiText('settings.customModels.loadError')}</InlineStatus>
          ) : null}
          <div style={{ display: 'flex', gap: 8 }}>
            {draft.strategy !== 'router' ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => setDraft({ ...draft, executionSequence: [...draft.executionSequence, { type: 'model', id: '' }] })}
              >
                {uiText('settings.customModels.step.add')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !valid || models.isError || providers.isError || (draft.strategy !== 'router' && acps.isError)}
              onClick={() => void save()}
            >
              {busy ? 'Salvando…' : 'Salvar modelo'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
              {uiText('common.cancel')}
            </Button>
          </div>
          {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
        </div>
      ) : null}
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={uiText('settings.customModels.delete.title')}
        message={`Remover “${pendingDelete?.name ?? ''}”? Modelos em uso precisam ser substituídos antes da remoção.`}
        confirmLabel="Remover"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() => pendingDelete && remove.mutate({ id: pendingDelete.id })}
        onCancel={() => {
          if (!remove.isPending) setPendingDelete(null);
        }}
      />
    </section>
  );
}
