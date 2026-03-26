import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import './ModelPicker.css';

interface Model {
  id: string;
  name: string;
  providerName: string;
}

interface ModelPickerProps {
  models: Model[];
  value: string;
  onChange: (modelId: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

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
  opencode: '#06b6d4',
  ollama: '#ffffff',
};

export const ModelPicker: React.FC<ModelPickerProps> = ({
  models,
  value,
  onChange,
  placeholder = 'Selecione um modelo...',
  disabled,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedModel = models.find((m) => m.id === value);

  const filtered = useMemo(() => {
    if (!search) return models;
    const q = search.toLowerCase();
    return models.filter(
      (m) => m.name.toLowerCase().includes(q) || m.providerName.toLowerCase().includes(q),
    );
  }, [models, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, Model[]>();
    for (const m of filtered) {
      const arr = map.get(m.providerName) || [];
      arr.push(m);
      map.set(m.providerName, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

  const handleOpen = () => {
    if (disabled) return;
    setIsOpen(true);
    setSearch('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSelect = (modelId: string) => {
    onChange(modelId);
    setIsOpen(false);
    setSearch('');
  };

  const handleBlur = (e: React.FocusEvent) => {
    if (containerRef.current?.contains(e.relatedTarget as Node)) return;
    setIsOpen(false);
    setSearch('');
  };

  return (
    <div className="model-picker" ref={containerRef} onBlur={handleBlur}>
      <button
        type="button"
        className={`model-picker__trigger ${isOpen ? 'open' : ''} ${disabled ? 'disabled' : ''}`}
        onClick={handleOpen}
      >
        {selectedModel ? (
          <div className="model-picker__selected">
            <span className="model-picker__model-name">{selectedModel.name}</span>
            <span
              className="model-picker__provider-tag"
              style={{
                borderColor: `${PROVIDER_COLORS[selectedModel.providerName] || '#666'}44`,
                color: PROVIDER_COLORS[selectedModel.providerName] || '#999',
              }}
            >
              {selectedModel.providerName}
            </span>
          </div>
        ) : (
          <span className="model-picker__placeholder">{placeholder}</span>
        )}
        <Icon
          name="chevron-right"
          size={14}
          className={`model-picker__arrow ${isOpen ? 'rotated' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="model-picker__dropdown">
          <div className="model-picker__search">
            <Icon name="search" size={14} />
            <input
              ref={inputRef}
              className="model-picker__search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar modelo ou provedor..."
            />
          </div>
          <div className="model-picker__list">
            {grouped.length === 0 ? (
              <div className="model-picker__empty">
                <Typography variant="body" color="surface-variant">
                  Nenhum modelo encontrado
                </Typography>
              </div>
            ) : (
              grouped.map(([providerName, provModels]) => (
                <div key={providerName} className="model-picker__group">
                  <div
                    className="model-picker__group-header"
                    style={{
                      borderLeftColor: PROVIDER_COLORS[providerName] || '#666',
                    }}
                  >
                    {providerName.toUpperCase()}
                  </div>
                  {provModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`model-picker__option ${m.id === value ? 'selected' : ''}`}
                      onClick={() => handleSelect(m.id)}
                    >
                      <span className="model-picker__option-name">{m.name}</span>
                      <span
                        className="model-picker__option-provider"
                        style={{ color: PROVIDER_COLORS[providerName] || '#999' }}
                      >
                        {providerName}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
