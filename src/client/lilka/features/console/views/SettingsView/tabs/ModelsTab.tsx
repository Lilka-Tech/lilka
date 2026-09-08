import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem, type ConsoleCatalogGridSection } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import {
  formatContextWindow,
  formatLastSyncLabel,
  formatSyncSummary,
  type ModelListItem,
  modelMetadataBadge,
  modelMetadataStatus,
} from '@/client/lilka/features/console/modelPresentation';
import { trpc } from '@/client/lilka/service';

type ModelGroup = {
  key: string;
  providerName: string;
  models: ModelListItem[];
};

const addModelGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
  alignItems: 'end',
  gap: 8,
  padding: 10,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};

const fieldLabelTextStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
};

const providerDisplayName = (providerName?: string | null) => {
  if (!providerName) return 'Sem provider';
  if (providerName === 'openai-account') return 'OpenAI (assinatura ChatGPT)';
  return providerName;
};

function modelToGridItem(m: ModelListItem): ConsoleCatalogGridItem {
  const metadataStatus = modelMetadataStatus(m);
  const metadata = modelMetadataBadge(metadataStatus);
  const contextLabel = formatContextWindow(m.contextWindow);

  return {
    id: m.id,
    name: m.name,
    meta: contextLabel ?? undefined,
    icon: 'Model',
    badges: <Chip tone={metadata.tone}>{metadata.label}</Chip>,
  };
}

export function ModelsTab() {
  const utils = trpc.useUtils();
  const models = trpc.modelRouter.queryModels.useQuery();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const userSettings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const syncAll = trpc.providerRouter.syncAllModels.useMutation({
    onSuccess: (result) => {
      setLastSyncAt(result.syncedAt ? new Date(result.syncedAt) : new Date());
      setLastSyncSynced(result.synced);
      setLastSyncFailedCount(result.failed.length);
      void utils.modelRouter.queryModels.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });
  const createModel = trpc.modelRouter.createModel.useMutation({
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const updateModel = trpc.modelRouter.updateModel.useMutation({
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const deleteModel = trpc.modelRouter.deleteModel.useMutation({
    onSuccess: () => {
      setPendingDelete(null);
      setPricingModelId(null);
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });
  const [pendingDelete, setPendingDelete] = useState<ModelListItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [providerId, setProviderId] = useState('');
  const [modelName, setModelName] = useState('');
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [lastSyncSynced, setLastSyncSynced] = useState<number | null>(null);
  const [lastSyncFailedCount, setLastSyncFailedCount] = useState<number | null>(null);
  const [pricingModelId, setPricingModelId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState({ input: '', output: '', cachedInput: '' });

  useEffect(() => {
    if (!userSettings.data?.lastModelsSyncAt) return;
    setLastSyncAt(new Date(userSettings.data.lastModelsSyncAt));
    setLastSyncSynced(userSettings.data.lastModelsSyncedCount ?? 0);
    setLastSyncFailedCount(userSettings.data.lastModelsSyncFailedCount ?? 0);
  }, [userSettings.data?.lastModelsSyncAt, userSettings.data?.lastModelsSyncedCount, userSettings.data?.lastModelsSyncFailedCount]);

  const availableProviders = providers.data ?? [];
  const selectedProviderId = providerId || availableProviders[0]?.id || '';
  const canCreate = Boolean(selectedProviderId && modelName.trim() && !createModel.isPending);
  const hasModelQueryError = models.isError || providers.isError;
  const modelGroups = useMemo<ModelGroup[]>(() => {
    const providerOrder = new Map(availableProviders.map((provider, index) => [provider.id, index]));
    const fallbackProviderOrder = Number.MAX_SAFE_INTEGER;
    const rawModels = (models.data ?? []) as unknown as ModelListItem[];
    const sortedModels = rawModels
      .map((model, index) => ({ index, model }))
      .sort((left, right) => {
        const leftProviderOrder = providerOrder.get(left.model.provider?.id ?? '') ?? fallbackProviderOrder;
        const rightProviderOrder = providerOrder.get(right.model.provider?.id ?? '') ?? fallbackProviderOrder;
        if (leftProviderOrder !== rightProviderOrder) return leftProviderOrder - rightProviderOrder;

        const providerNameComparison = providerDisplayName(left.model.provider?.name).localeCompare(
          providerDisplayName(right.model.provider?.name),
          undefined,
          {
            sensitivity: 'base',
          },
        );
        if (providerNameComparison !== 0) return providerNameComparison;

        const modelNameComparison = left.model.name.localeCompare(right.model.name, undefined, { sensitivity: 'base' });
        if (modelNameComparison !== 0) return modelNameComparison;

        return left.index - right.index;
      });

    return sortedModels.reduce<ModelGroup[]>((groups, { model }) => {
      const key = model.provider?.id ?? '__missing-provider';
      const providerName = providerDisplayName(model.provider?.name);
      const currentGroup = groups.at(-1);

      if (currentGroup?.key === key) {
        currentGroup.models.push(model);
        return groups;
      }

      groups.push({ key, providerName, models: [model] });
      return groups;
    }, []);
  }, [availableProviders, models.data]);

  const modelSections = useMemo((): ConsoleCatalogGridSection[] => {
    return modelGroups.map((group) => ({
      title: `${group.providerName} (${group.models.length})`,
      items: group.models.map(modelToGridItem),
    }));
  }, [modelGroups]);

  const saveModel = async () => {
    try {
      await createModel.mutateAsync({ providerId: selectedProviderId, name: modelName.trim() });
      setModelName('');
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  const selectedPricingModel = ((models.data ?? []) as unknown as ModelListItem[]).find((model) => model.id === pricingModelId) ?? null;
  const selectPricingModel = (id: string) => {
    const model = ((models.data ?? []) as unknown as ModelListItem[]).find((candidate) => candidate.id === id);
    if (!model) {
      setPricingModelId(null);
      return;
    }
    setPricingModelId(id);
    setEditName(model.name);
    setEditError(null);
    updateModel.reset();
    setPricingDraft({
      input: model.pricePerMTokensIn?.toString() ?? '',
      output: model.pricePerMTokensOut?.toString() ?? '',
      cachedInput: model.pricePerMTokensCachedIn?.toString() ?? '',
    });
  };
  const parsePrice = (value: string) => (value.trim() === '' ? null : Number(value));
  const pricingValues = [pricingDraft.input, pricingDraft.output, pricingDraft.cachedInput].map(parsePrice);
  const pricingValid = pricingValues.every((value) => value == null || (Number.isFinite(value) && value >= 0));
  const savePricing = async () => {
    if (!selectedPricingModel || !pricingValid) return;
    if (!editName.trim()) {
      setEditError('O nome do modelo não pode ficar vazio.');
      return;
    }
    setEditError(null);
    try {
      await updateModel.mutateAsync({
        id: selectedPricingModel.id,
        name: editName.trim(),
        ...(selectedPricingModel.provider?.billingMode === 'metered'
          ? {
              pricePerMTokensIn: pricingValues[0],
              pricePerMTokensOut: pricingValues[1],
              pricePerMTokensCachedIn: pricingValues[2],
            }
          : {}),
      });
      setPricingModelId(null);
      void utils.agentRouter.queryAgents.invalidate();
    } catch {
      /* Mutation state keeps the editor open with a retryable error. */
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Excluir modelo"
        message={
          pendingDelete
            ? `Excluir "${pendingDelete.name}" deste catálogo local? Referências de agentes, preferências, Harness ou execuções ativas bloqueiam a exclusão. O provider e suas credenciais permanecem. Uma sincronização pode adicionar novamente um modelo oferecido pelo provider.`
            : ''
        }
        confirmLabel="Excluir modelo"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={deleteModel.isPending}
        errorMessage={deleteModel.error?.message ?? null}
        onConfirm={() => pendingDelete && deleteModel.mutate({ id: pendingDelete.id })}
        onCancel={() => {
          if (!deleteModel.isPending) setPendingDelete(null);
        }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Modelos disponíveis</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
            Sincroniza providers configurados e contas OAuth conectadas, incluindo ChatGPT.
            {lastSyncAt ? (
              <>
                {' '}
                {formatLastSyncLabel(lastSyncAt)}
                {lastSyncSynced != null ? ` · ${formatSyncSummary(lastSyncSynced, lastSyncFailedCount ?? 0)}` : null}
              </>
            ) : null}
          </div>
        </div>
        <Button variant="default" size="sm" onClick={() => syncAll.mutate()} disabled={syncAll.isPending} leftIcon={<Icon name="Refresh" size="sm" />}>
          {syncAll.isPending ? 'Sincronizando...' : 'Sincronizar'}
        </Button>
      </div>

      <div style={addModelGridStyle}>
        <label style={fieldLabelStyle}>
          <span style={fieldLabelTextStyle}>Provider</span>
          <select value={selectedProviderId} onChange={(e) => setProviderId(e.target.value)} disabled={availableProviders.length === 0} style={inputStyle}>
            {availableProviders.length === 0 ? <option value="">Nenhum provider configurado</option> : null}
            {availableProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {providerDisplayName(provider.name)}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldLabelStyle}>
          <span style={fieldLabelTextStyle}>Modelo</span>
          <input placeholder="modelo: gpt-4o, llama3.2, meu-modelo" value={modelName} onChange={(e) => setModelName(e.target.value)} style={inputStyle} />
        </label>
        <Button
          variant="primary"
          size="sm"
          disabled={!canCreate}
          onClick={() => void saveModel()}
          leftIcon={<Icon name="Plus" size="sm" />}
          style={{ justifySelf: 'stretch', minWidth: 0, width: '100%' }}
        >
          {createModel.isPending ? 'Adicionando...' : 'Adicionar modelo'}
        </Button>
      </div>

      {models.isLoading || providers.isLoading ? <InlineStatus compact>Carregando modelos e providers configurados.</InlineStatus> : null}
      {hasModelQueryError ? (
        <InlineStatus tone="error" compact>
          Não foi possível carregar modelos ou providers. Atualize a Console depois de verificar o servidor local.
        </InlineStatus>
      ) : null}
      {syncAll.isError ? (
        <InlineStatus tone="error" compact>
          Não foi possível sincronizar os modelos. {syncAll.error?.message ?? 'Tente novamente depois de revisar o provider.'}
        </InlineStatus>
      ) : syncAll.isSuccess ? (
        <InlineStatus tone="success" compact>
          Sincronização concluída. {lastSyncSynced != null ? formatSyncSummary(lastSyncSynced, lastSyncFailedCount ?? 0) : 'A lista de modelos foi atualizada.'}
        </InlineStatus>
      ) : null}
      {createModel.isError ? (
        <InlineStatus tone="error" compact>
          Não foi possível adicionar o modelo. {createModel.error?.message ?? 'Revise o provider selecionado e o nome informado.'}
        </InlineStatus>
      ) : createModel.isSuccess ? (
        <InlineStatus tone="success" compact>
          Modelo adicionado. A lista será atualizada com o provider vinculado.
        </InlineStatus>
      ) : null}

      <ConsoleCatalogGrid
        sections={modelSections}
        emptyTitle="Nenhum modelo configurado"
        emptyDescription="Configure um provider e sincronize os modelos disponíveis, ou adicione um modelo manualmente pelo formulário acima."
        searchPlaceholder="Buscar modelos..."
        ariaLabel="Modelos disponíveis"
        onItemClick={selectPricingModel}
        selectedId={pricingModelId}
      />
      {selectedPricingModel ? (
        <div style={addModelGridStyle}>
          <div style={{ gridColumn: '1 / -1', fontSize: 12, fontWeight: 600 }}>Editar modelo · {selectedPricingModel.name}</div>
          <label style={{ ...fieldLabelStyle, gridColumn: '1 / -1' }}>
            <span style={fieldLabelTextStyle}>Nome do modelo</span>
            <input
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              aria-required="true"
              aria-invalid={Boolean(editError)}
              style={inputStyle}
            />
            <span style={fieldLabelTextStyle}>
              Nome enviado ao provider nas próximas execuções. As referências por ID são preservadas. A sincronização pode adicionar novamente o nome original
              do catálogo.
            </span>
          </label>
          {selectedPricingModel.provider?.billingMode === 'metered' ? <div style={{ gridColumn: '1 / -1' }}>Preço por milhão de tokens</div> : null}
          {selectedPricingModel.provider?.billingMode === 'metered'
            ? (
                [
                  ['Entrada', 'input'],
                  ['Saída', 'output'],
                  ['Entrada em cache', 'cachedInput'],
                ] as const
              ).map(([label, field]) => (
                <label key={field} style={fieldLabelStyle}>
                  <span style={fieldLabelTextStyle}>{label}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pricingDraft[field]}
                    onChange={(event) => setPricingDraft((current) => ({ ...current, [field]: event.target.value }))}
                    placeholder="Desconhecido"
                    style={inputStyle}
                  />
                </label>
              ))
            : null}
          <Button variant="primary" size="sm" disabled={!pricingValid || updateModel.isPending} onClick={() => void savePricing()}>
            {updateModel.isPending ? 'Salvando modelo' : 'Salvar modelo'}
          </Button>
          <Button variant="ghost" size="sm" disabled={updateModel.isPending || deleteModel.isPending} onClick={() => setPricingModelId(null)}>
            Cancelar edição
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={updateModel.isPending || deleteModel.isPending}
            onClick={() => {
              deleteModel.reset();
              setPendingDelete(selectedPricingModel);
            }}
          >
            Excluir modelo
          </Button>
          {editError ? <InlineStatus tone="error">{editError}</InlineStatus> : null}
          {updateModel.isError ? <InlineStatus tone="error">{updateModel.error.message}</InlineStatus> : null}
        </div>
      ) : null}
    </div>
  );
}
