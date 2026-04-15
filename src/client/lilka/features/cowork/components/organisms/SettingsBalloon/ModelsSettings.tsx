import type React from 'react';
import { useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import { PROVIDER_COLORS } from '@/client/lilka/constants/provider-colors';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import { groupModelsByProvider } from '@/client/lilka/utils/model-grouping';
import { useModels } from '../../../hooks/useModels';

const SKELETON_CLASS =
  'min-h-4 mb-[var(--spacing-3)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';

const ModelsSkeleton: React.FC = () => (
  <div className="flex flex-col gap-[var(--spacing-3)]">
    <div className={SKELETON_CLASS} style={{ width: '60%', height: '16px' }} />
    <div className={SKELETON_CLASS} style={{ width: '100%', height: '36px' }} />
    {[1, 2, 3].map((i) => (
      <div key={i} className={SKELETON_CLASS} style={{ width: '100%', height: '32px' }} />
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
    <div className="flex flex-col gap-[var(--spacing-3)]">
      <div className="flex items-center justify-between gap-[var(--spacing-3)]">
        <Typography
          variant="body"
          color="surface-variant"
          className="mb-0 flex-1"
        >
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
            className={syncStatus === 'syncing' ? 'animate-spin' : ''}
          />
          {syncStatus === 'syncing'
            ? ' Sincronizando...'
            : syncStatus === 'done'
              ? ' Atualizado!'
              : ' Atualizar Modelos'}
        </Button>
      </div>

      <div className="flex items-center gap-[var(--spacing-2)] rounded-[var(--radius-sm)] border border-[var(--outline-variant)] bg-surface-container-low px-[var(--spacing-3)] text-[var(--on-surface-variant)] transition-colors duration-[var(--transition-fast)] focus-within:border-[rgba(6,182,212,0.3)]">
        <Icon name="search" size={14} />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar modelo ou provedor..."
          fullWidth
          className="border-transparent bg-transparent text-[length:var(--text-sm)] shadow-none focus-visible:border-transparent focus-visible:shadow-none"
        />
      </div>

      {grouped.length > 1 && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={toggleAll}>
            {allExpanded ? 'Recolher tudo' : 'Expandir tudo'}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-[var(--spacing-2)]">
        {grouped.map(([providerName, provModels]) => {
          const isExpanded = expandedProviders.has(providerName) || !!search;
          const color = PROVIDER_COLORS[providerName] || '#666';

          return (
            <div key={providerName}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-[var(--spacing-3)] rounded-r-[var(--radius-sm)] border-none border-l-[3px] bg-surface-container-high px-[var(--spacing-4)] py-[var(--spacing-3)] text-left font-[var(--font-family-base)] text-[length:var(--text-xs)] font-bold tracking-[0.06em] text-[var(--on-surface)] transition-colors duration-[var(--transition-fast)] hover:bg-surface-container-highest"
                onClick={() => toggleProvider(providerName)}
                style={{ borderLeftColor: color }}
              >
                <Typography
                  variant="label"
                  className="flex-1 font-bold tracking-[0.06em]"
                >
                  {providerName.toUpperCase()}
                </Typography>
                <Badge label={String(provModels.length)} variant="outline" size="sm" />
                <Icon
                  name="chevron-right"
                  size={12}
                  className={cn(
                    'text-[var(--on-surface-variant)] transition-transform duration-[var(--transition-fast)]',
                    isExpanded && 'rotate-90',
                  )}
                />
              </button>
              {isExpanded && (
                <div className="flex flex-col">
                  {provModels.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between py-[var(--spacing-2)] pl-[var(--spacing-8)] pr-[var(--spacing-4)] text-[length:var(--text-sm)] text-[var(--on-surface)] transition-colors duration-[var(--transition-fast)] hover:bg-surface-container-high"
                    >
                      <Typography
                        variant="body"
                        className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[length:var(--text-sm)]"
                      >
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
