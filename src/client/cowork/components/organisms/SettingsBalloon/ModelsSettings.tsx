import type React from 'react';
import { useMemo, useState } from 'react';
import { PROVIDER_COLORS } from '@/client/shared/constants/provider-colors';
import { useModels } from '../../../hooks/useModels';
import { trpc } from '@/client/shared/service';
import { groupModelsByProvider } from '@/client/shared/utils/model-grouping';
import { Button } from '@/client/shared/components/atoms/Button';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';

export const ModelsSettings: React.FC = () => {
  const { models, isLoading } = useModels();
  const [search, setSearch] = useState('');
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(new Set());
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'done'>('idle');
  const utils = trpc.useUtils();
  const syncAllModels = trpc.providerRouter.syncAllModels.useMutation({
    onSuccess: (data) => {
      utils.modelRouter.queryModels.invalidate();
      setSyncStatus('done');
      setTimeout(() => setSyncStatus('idle'), 2000);
    },
    onError: () => {
      setSyncStatus('idle');
    },
  });

  const handleSync = () => {
    setSyncStatus('syncing');
    syncAllModels.mutate();
  };

  const filtered = useMemo(() => {
    if (!search) return models;
    const q = search.toLowerCase();
    return models.filter(
      (m) => m.name.toLowerCase().includes(q) || m.providerName.toLowerCase().includes(q),
    );
  }, [models, search]);

  const grouped = useMemo(() => groupModelsByProvider(filtered), [filtered]);

  const toggleProvider = (name: string) => {
    setExpandedProviders((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="models-settings">
        <Typography variant="body" color="surface-variant">
          Carregando modelos...
        </Typography>
      </div>
    );
  }

  return (
    <div className="models-settings">
      <div className="models-header-row">
        <Typography variant="body" color="surface-variant" className="models-hint">
          {models.length} modelos disponíveis de {grouped.length} provedores.
        </Typography>
        <Button
          variant="primary"
          size="sm"
          onClick={handleSync}
          disabled={syncStatus === 'syncing'}
        >
          <Icon name="refresh-cw" size={12} className={syncStatus === 'syncing' ? 'spin-animation' : ''} />
          {syncStatus === 'syncing' ? ' Sincronizando...' : syncStatus === 'done' ? ' Atualizado!' : ' Atualizar Modelos'}
        </Button>
      </div>

      <div className="models-search">
        <Icon name="search" size={14} />
        <input
          className="models-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar modelo ou provedor..."
        />
      </div>

      <div className="models-list">
        {grouped.map(([providerName, provModels]) => {
          const isExpanded = expandedProviders.has(providerName) || !!search;
          const color = PROVIDER_COLORS[providerName] || '#666';

          return (
            <div key={providerName} className="models-group">
              <button
                type="button"
                className="models-group__header"
                onClick={() => toggleProvider(providerName)}
                style={{ borderLeftColor: color }}
              >
                <span className="models-group__name">{providerName.toUpperCase()}</span>
                <span className="models-group__count">{provModels.length}</span>
                <Icon
                  name="chevron-right"
                  size={12}
                  className={`models-group__chevron ${isExpanded ? 'expanded' : ''}`}
                />
              </button>
              {isExpanded && (
                <div className="models-group__items">
                  {provModels.map((m) => (
                    <div key={m.id} className="models-item">
                      <span className="models-item__name">{m.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
