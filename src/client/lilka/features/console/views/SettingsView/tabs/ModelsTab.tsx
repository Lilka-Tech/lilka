import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  countPendingMetadata,
  formatContextWindow,
  formatLastSyncLabel,
  formatSyncSummary,
  groupModelsWithinProvider,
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

const textBreakStyle: CSSProperties = {
  minWidth: 0,
  overflowWrap: 'anywhere',
  wordBreak: 'break-word',
};

const modelMetaStyle: CSSProperties = {
  ...textBreakStyle,
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
};

const providerDisplayName = (providerName?: string | null) => {
  if (!providerName) return 'Sem provider';
  if (providerName === 'openai-account') return 'OpenAI (assinatura ChatGPT)';
  return providerName;
};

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
  const [providerId, setProviderId] = useState('');
  const [modelName, setModelName] = useState('');
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [lastSyncSynced, setLastSyncSynced] = useState<number | null>(null);
  const [lastSyncFailedCount, setLastSyncFailedCount] = useState<number | null>(null);
  const [collapsedProviders, setCollapsedProviders] = useState<Set<string>>(() => new Set());
  const [collapsedExperimental, setCollapsedExperimental] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!userSettings.data?.lastModelsSyncAt) return;
    setLastSyncAt(new Date(userSettings.data.lastModelsSyncAt));
    setLastSyncSynced(userSettings.data.lastModelsSyncedCount ?? 0);
    setLastSyncFailedCount(userSettings.data.lastModelsSyncFailedCount ?? 0);
  }, [userSettings.data?.lastModelsSyncAt, userSettings.data?.lastModelsSyncedCount, userSettings.data?.lastModelsSyncFailedCount]);

  const toggleProvider = (providerKey: string) => {
    setCollapsedProviders((current) => {
      const next = new Set(current);
      if (next.has(providerKey)) next.delete(providerKey);
      else next.add(providerKey);
      return next;
    });
  };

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

  const saveModel = async () => {
    try {
      await createModel.mutateAsync({ providerId: selectedProviderId, name: modelName.trim() });
      setModelName('');
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {modelGroups.map((group) => {
          const expanded = !collapsedProviders.has(group.key);
          const pendingCount = countPendingMetadata(group.models);
          const sections = groupModelsWithinProvider(group.models);
          const experimentalCollapsed = collapsedExperimental.has(group.key);

          return (
            <div
              key={group.key}
              style={{
                display: 'flex',
                flexDirection: 'column',
                background: 'var(--lk-bg-2)',
                border: '1px solid var(--lk-border)',
                borderRadius: 'var(--lk-r-sm)',
              }}
            >
              <button
                type="button"
                onClick={() => toggleProvider(group.key)}
                aria-expanded={expanded}
                aria-controls={`model-group-${group.key}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  border: 0,
                  borderBottom: expanded ? '1px solid var(--lk-border)' : 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  textAlign: 'left',
                  width: '100%',
                  color: 'inherit',
                  minWidth: 0,
                }}
              >
                <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-3)', transform: expanded ? 'rotate(90deg)' : undefined }} />
                <Icon name="Tool" size="sm" />
                <div title={group.providerName} style={{ ...textBreakStyle, flex: 1, fontSize: 12.5, fontWeight: 600 }}>
                  {group.providerName}
                </div>
                <Chip tone="default">{group.models.length} modelos</Chip>
                {pendingCount > 0 ? <Chip tone="info">{pendingCount} pendentes</Chip> : null}
              </button>

              {expanded
                ? sections.map((section, sectionIndex) => {
                    const isExperimental = section.bucket === 'experimental';
                    const sectionExpanded = !isExperimental || !experimentalCollapsed;

                    return (
                      <div key={`${group.key}-${section.bucket}`} style={{ display: 'grid' }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '6px 10px',
                            borderTop: sectionIndex === 0 ? 'none' : '1px solid var(--lk-border)',
                            background: 'color-mix(in srgb, var(--lk-panel) 55%, transparent)',
                          }}
                        >
                          {isExperimental ? (
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedExperimental((current) => {
                                  const next = new Set(current);
                                  if (next.has(group.key)) next.delete(group.key);
                                  else next.add(group.key);
                                  return next;
                                })
                              }
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                border: 0,
                                background: 'transparent',
                                cursor: 'pointer',
                                padding: 0,
                                fontFamily: 'inherit',
                                color: 'inherit',
                                flex: 1,
                                textAlign: 'left',
                              }}
                            >
                              <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-3)', transform: sectionExpanded ? 'rotate(90deg)' : undefined }} />
                              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-3)' }}>{section.label}</span>
                              <Chip tone="default">{section.models.length}</Chip>
                            </button>
                          ) : (
                            <>
                              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-3)', flex: 1 }}>{section.label}</span>
                              <Chip tone="default">{section.models.length}</Chip>
                            </>
                          )}
                        </div>

                        {sectionExpanded
                          ? section.models.map((m, index) => {
                              const metadataStatus = modelMetadataStatus(m);
                              const metadata = modelMetadataBadge(metadataStatus);
                              const contextLabel = formatContextWindow(m.contextWindow);

                              return (
                                <div
                                  key={m.id}
                                  id={sectionIndex === 0 && index === 0 ? `model-group-${group.key}` : undefined}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 10,
                                    padding: '8px 10px',
                                    borderTop: '1px solid var(--lk-border)',
                                    minWidth: 0,
                                  }}
                                >
                                  <Icon name="Model" size="sm" />
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                      <div title={m.name} style={{ ...textBreakStyle, fontSize: 12.5, fontWeight: 500, flex: 1 }}>
                                        {m.name}
                                      </div>
                                      <Chip tone={metadata.tone}>{metadata.label}</Chip>
                                    </div>
                                    {contextLabel ? (
                                      <div className="lk-mono" title={contextLabel} style={modelMetaStyle}>
                                        {contextLabel}
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })
                          : null}
                      </div>
                    );
                  })
                : null}
            </div>
          );
        })}
        {(models.data ?? []).length === 0 && !models.isLoading && !hasModelQueryError ? (
          <EmptyState
            icon="Model"
            title="Nenhum modelo configurado"
            description="Configure um provider e sincronize os modelos disponíveis, ou adicione um modelo manualmente pelo formulário acima."
            density="inline"
          />
        ) : null}
      </div>
    </div>
  );
}
