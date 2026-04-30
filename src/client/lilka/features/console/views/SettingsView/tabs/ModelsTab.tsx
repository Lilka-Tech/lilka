import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

type ModelItem = {
  id: string;
  name: string;
  contextWindow?: number | null;
  provider?: { id: string; name: string } | null;
};

type ModelGroup = {
  key: string;
  providerName: string;
  models: ModelItem[];
};

export function ModelsTab() {
  const utils = trpc.useUtils();
  const models = trpc.modelRouter.queryModels.useQuery();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const syncAll = trpc.providerRouter.syncAllModels.useMutation({
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const createModel = trpc.modelRouter.createModel.useMutation({
    onSuccess: () => utils.modelRouter.queryModels.invalidate(),
  });
  const [providerId, setProviderId] = useState('');
  const [modelName, setModelName] = useState('');

  const availableProviders = providers.data ?? [];
  const selectedProviderId = providerId || availableProviders[0]?.id || '';
  const canCreate = selectedProviderId && modelName.trim() && !createModel.isPending;
  const modelGroups = useMemo<ModelGroup[]>(() => {
    const providerOrder = new Map(availableProviders.map((provider, index) => [provider.id, index]));
    const fallbackProviderOrder = Number.MAX_SAFE_INTEGER;
    const sortedModels = (models.data ?? [])
      .map((model, index) => ({ index, model }))
      .sort((left, right) => {
        const leftProviderOrder = providerOrder.get(left.model.provider?.id ?? '') ?? fallbackProviderOrder;
        const rightProviderOrder = providerOrder.get(right.model.provider?.id ?? '') ?? fallbackProviderOrder;
        if (leftProviderOrder !== rightProviderOrder) return leftProviderOrder - rightProviderOrder;

        const providerNameComparison = (left.model.provider?.name ?? '').localeCompare(right.model.provider?.name ?? '', undefined, {
          sensitivity: 'base',
        });
        if (providerNameComparison !== 0) return providerNameComparison;

        const modelNameComparison = left.model.name.localeCompare(right.model.name, undefined, { sensitivity: 'base' });
        if (modelNameComparison !== 0) return modelNameComparison;

        return left.index - right.index;
      });

    return sortedModels.reduce<ModelGroup[]>((groups, { model }) => {
      const key = model.provider?.id ?? '__missing-provider';
      const providerName = model.provider?.name ?? 'Sem provider';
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
    await createModel.mutateAsync({ providerId: selectedProviderId, name: modelName.trim() });
    setModelName('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Modelos disponíveis</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Sincroniza com os providers configurados.</div>
        </div>
        <Button variant="default" size="sm" onClick={() => syncAll.mutate()} disabled={syncAll.isPending} leftIcon={<Icon name="Refresh" size="sm" />}>
          {syncAll.isPending ? 'Sincronizando...' : 'Sincronizar'}
        </Button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1.4fr auto',
          gap: 8,
          padding: 10,
          border: '1px solid var(--lk-border)',
          borderRadius: 'var(--lk-r-sm)',
          background: 'var(--lk-bg-2)',
        }}
      >
        <select value={selectedProviderId} onChange={(e) => setProviderId(e.target.value)} style={inputStyle}>
          {availableProviders.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.name}
            </option>
          ))}
        </select>
        <input placeholder="modelo: gpt-4o, llama3.2, meu-modelo" value={modelName} onChange={(e) => setModelName(e.target.value)} style={inputStyle} />
        <Button variant="primary" size="sm" disabled={!canCreate} onClick={saveModel} leftIcon={<Icon name="Plus" size="sm" />}>
          Adicionar
        </Button>
      </div>

      {models.isLoading ? <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando...</div> : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {modelGroups.map((group) => (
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--lk-border)' }}>
              <Icon name="Tool" size="sm" />
              <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600 }}>{group.providerName}</div>
              <Chip tone="default">{group.models.length} modelos</Chip>
            </div>

            {group.models.map((m, index) => (
              <div
                key={m.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  borderTop: index === 0 ? 'none' : '1px solid var(--lk-border)',
                }}
              >
                <Icon name="Model" size="sm" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 500 }}>{m.name}</div>
                  <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                    {m.contextWindow ? `${m.contextWindow} tokens` : 'generic'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))}
        {(models.data ?? []).length === 0 && !models.isLoading ? (
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum modelo. Configure um provider na aba ao lado.</div>
        ) : null}
      </div>
    </div>
  );
}
