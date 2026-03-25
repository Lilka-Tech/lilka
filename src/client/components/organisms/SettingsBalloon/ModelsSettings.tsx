import type React from 'react';
import { useMemo, useState } from 'react';
import { useModels } from '../../../hooks/useModels';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';

const PROVIDER_COLORS: Record<string, string> = {
  openai: '#10a37f',
  anthropic: '#d4a27f',
  google: '#4285f4',
  groq: '#f55036',
  mistral: '#ff7000',
  cohere: '#39594d',
  together: '#6366f1',
  replicate: '#0a0a0a',
  huggingface: '#ffbd45',
  openrouter: '#8b5cf6',
  opencode: '#a78bfa',
  ollama: '#ffffff',
};

export const ModelsSettings: React.FC = () => {
  const { models, isLoading } = useModels();
  const [search, setSearch] = useState('');
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(new Set());

  const filtered = useMemo(() => {
    if (!search) return models;
    const q = search.toLowerCase();
    return models.filter(
      (m) => m.name.toLowerCase().includes(q) || m.providerName.toLowerCase().includes(q),
    );
  }, [models, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof models>();
    for (const m of filtered) {
      const arr = map.get(m.providerName) || [];
      arr.push(m);
      map.set(m.providerName, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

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
      <Typography variant="body" color="surface-variant" className="models-hint">
        {models.length} modelos disponíveis de {grouped.length} provedores. Configure chaves de API
        na aba Provedores para ativar.
      </Typography>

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
                      <span className="models-item__provider" style={{ color }}>
                        {providerName}
                      </span>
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
