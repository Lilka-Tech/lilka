import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { PROVIDER_COLORS } from '@/client/lilka/constants/provider-colors';
import { groupModelsByProvider } from '@/client/lilka/utils/model-grouping';
import { useModelFilters } from '../../../hooks/useModelFilters';
import './ModelPicker.css';

interface Model {
  id: string;
  name: string;
  providerName: string;
  inputModalities: string[];
  outputModalities: string[];
}

interface ModelPickerProps {
  models: Model[];
  value: string;
  onChange: (modelId: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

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

  const {
    filtered: modalityFiltered,
    availableInputs,
    availableOutputs,
    selectedInputs,
    selectedOutputs,
    toggleInput,
    toggleOutput,
  } = useModelFilters(models);

  const selectedModel = models.find((m) => m.id === value);

  const filtered = useMemo(() => {
    if (!search) return modalityFiltered;
    const q = search.toLowerCase();
    return modalityFiltered.filter(
      (m) => m.name.toLowerCase().includes(q) || m.providerName.toLowerCase().includes(q),
    );
  }, [modalityFiltered, search]);

  const grouped = useMemo(() => groupModelsByProvider(filtered), [filtered]);

  const hasFilters = availableInputs.length > 0 || availableOutputs.length > 0;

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
          {hasFilters && (
            <div className="model-picker__filters">
              {availableInputs.length > 0 && (
                <div className="model-picker__filter-row">
                  <span className="model-picker__filter-label">Input</span>
                  {availableInputs.map((mod) => (
                    <button
                      key={`in-${mod}`}
                      type="button"
                      className={`model-picker__chip ${selectedInputs.has(mod) ? 'active' : ''}`}
                      onClick={() => toggleInput(mod)}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              )}
              {availableOutputs.length > 0 && (
                <div className="model-picker__filter-row">
                  <span className="model-picker__filter-label">Output</span>
                  {availableOutputs.map((mod) => (
                    <button
                      key={`out-${mod}`}
                      type="button"
                      className={`model-picker__chip ${selectedOutputs.has(mod) ? 'active' : ''}`}
                      onClick={() => toggleOutput(mod)}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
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
                      <span className="model-picker__option-meta">
                        {m.inputModalities.length > 0 && (
                          <span className="model-picker__option-modalities">
                            {m.inputModalities.map((mod) => (
                              <span key={mod} className="model-picker__option-modality">
                                {mod}
                              </span>
                            ))}
                          </span>
                        )}
                        <span
                          className="model-picker__option-provider"
                          style={{ color: PROVIDER_COLORS[providerName] || '#999' }}
                        >
                          {providerName}
                        </span>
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
