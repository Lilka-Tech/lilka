import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Button } from '../../../components/atoms/Button/index.js';
import { Chip } from '../../../components/atoms/Chip/index.js';
import { Icon } from '../../../components/atoms/Icon/index.js';
import { inputStyle } from '../../../components/molecules/inputStyle.js';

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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {(models.data ?? []).map((m) => (
          <div
            key={m.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 10px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 'var(--lk-r-sm)',
            }}
          >
            <Icon name="Model" size="sm" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{m.name}</div>
              <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                {m.contextWindow ? `${m.contextWindow} tokens` : 'generic'}
              </div>
            </div>
            <Chip tone="default">{m.provider?.name ?? '—'}</Chip>
          </div>
        ))}
        {(models.data ?? []).length === 0 && !models.isLoading ? (
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum modelo. Configure um provider na aba ao lado.</div>
        ) : null}
      </div>
    </div>
  );
}
