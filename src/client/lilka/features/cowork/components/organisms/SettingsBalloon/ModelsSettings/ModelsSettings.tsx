import { useModels } from '@client/lilka/features/cowork/hooks/useModels';
import type React from 'react';
import { useMemo, useState } from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Input } from '@/client/lilka/components/atoms/Input';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { PROVIDER_COLORS } from '@/client/lilka/constants/provider-colors';
import { trpc } from '@/client/lilka/service';
import { groupModelsByProvider } from '@/client/lilka/utils/model-grouping';

const ModelsSkeleton: React.FC = () => (
  <div className="models-settings">
    <div className="settings-skeleton" style={{ width: '60%', height: '16px' }} />
    <div className="settings-skeleton" style={{ width: '100%', height: '36px' }} />
    {[1, 2, 3].map((i) => (
      <div key={i} className="settings-skeleton" style={{ width: '100%', height: '32px' }} />
    ))}
  </div>
);

export const ModelsSettings: React.FC = () => {
  const { models, isLoading } = useModels();
  const [search, setSearch] = useState('');
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(new Set());
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'done'>('idle');
  const utils = trpc.useUtils();
  const syncAllModels = trpc.providerRouter.syncAllModels.useMutation({
    onSuccess: () => {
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

  const allExpanded = grouped.every(([name]) => expandedProviders.has(name));

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedProviders(new Set());
    } else {
      setExpandedProviders(new Set(grouped.map(([name]) => name)));
    }
  };

  if (isLoading) {
    return <ModelsSkeleton />;
  }

  return (
    <div className="models-settings">
      <div className="models-header-row">
        <Typography variant="body" color="surface-variant" className="models-hint">
          {models.length} modelos disponiveis de {grouped.length} provedores.
        </Typography>
        <Button
          variant="primary"
          size="sm"
          onClick={handleSync}
          disabled={syncStatus === 'syncing'}
        >
          <Icon
            name="refresh-cw"
            size={12}
            className={syncStatus === 'syncing' ? 'spin-animation' : ''}
          />
          {syncStatus === 'syncing'
            ? ' Sincronizando...'
            : syncStatus === 'done'
              ? ' Atualizado!'
              : ' Atualizar Modelos'}
        </Button>
      </div>

      <div className="models-search">
        <Icon name="search" size={14} />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar modelo ou provedor..."
          fullWidth
          className="models-search-input-atom"
        />
      </div>

      {grouped.length > 1 && (
        <div className="models-expand-actions">
          <Button variant="ghost" size="sm" onClick={toggleAll}>
            {allExpanded ? 'Recolher tudo' : 'Expandir tudo'}
          </Button>
        </div>
      )}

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
                <Typography variant="label" className="models-group__name">
                  {providerName.toUpperCase()}
                </Typography>
                <Badge label={String(provModels.length)} variant="outline" size="sm" />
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
                      <Typography variant="body" className="models-item__name">
                        {m.name}
                      </Typography>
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
