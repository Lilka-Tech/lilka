import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { PROVIDER_COLORS } from '@/client/lilka/constants/provider-colors';
import { cn } from '@/client/lilka/lib/utils';
import { groupModelsByProvider } from '@/client/lilka/utils/model-grouping';
import { useModelFilters } from '../../hooks/useModelFilters';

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

const FILTER_LABEL_CLASS =
  'min-w-[48px] text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--on-surface-variant)]';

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
    <div className="relative" ref={containerRef} onBlur={handleBlur}>
      <button
        type="button"
        className={cn(
          'flex w-full items-center justify-between gap-[var(--spacing-2)] rounded-[var(--radius-sm)] border border-[var(--outline-variant)] bg-surface-container-low px-[var(--spacing-3)] py-[var(--spacing-2)] text-left font-[var(--font-family-base)] text-[length:var(--text-sm)] text-[var(--on-surface)]',
          disabled
            ? 'cursor-not-allowed opacity-50'
            : 'cursor-pointer hover:border-[var(--outline)]',
          isOpen && 'border-[var(--on-surface-variant)]',
        )}
        onClick={handleOpen}
      >
        {selectedModel ? (
          <div className="flex min-w-0 flex-1 items-center gap-[var(--spacing-2)]">
            <span className="overflow-hidden text-ellipsis whitespace-nowrap">
              {selectedModel.name}
            </span>
            <span
              className="shrink-0 whitespace-nowrap rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.03em]"
              style={{
                borderColor: `${PROVIDER_COLORS[selectedModel.providerName] || '#666'}44`,
                color: PROVIDER_COLORS[selectedModel.providerName] || '#999',
              }}
            >
              {selectedModel.providerName}
            </span>
          </div>
        ) : (
          <span className="text-[var(--on-surface-variant)] opacity-50">{placeholder}</span>
        )}
        <Icon
          name="chevron-right"
          size={14}
          className={cn(
            'shrink-0 text-[var(--on-surface-variant)] transition-transform duration-150',
            isOpen && 'rotate-90',
          )}
        />
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-[var(--z-dropdown)] flex max-h-80 flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-surface-container shadow-[0_12px_32px_rgba(0,0,0,0.4)]">
          {hasFilters && (
            <div className="flex flex-col gap-[var(--spacing-1)] border-b border-[var(--outline-variant)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
              {availableInputs.length > 0 && (
                <div className="flex items-center gap-[var(--spacing-1)]">
                  <span className={FILTER_LABEL_CLASS}>Input</span>
                  {availableInputs.map((mod) => (
                    <button
                      key={`in-${mod}`}
                      type="button"
                      className={cn(
                        'cursor-pointer rounded-full border border-[var(--outline-variant)] bg-transparent px-2 py-[2px] font-[var(--font-family-base)] text-[11px] font-medium capitalize text-[var(--on-surface-variant)] transition-all duration-[120ms]',
                        'hover:border-[var(--outline)] hover:text-[var(--on-surface)]',
                        'disabled:cursor-not-allowed disabled:opacity-30',
                        selectedInputs.has(mod) &&
                          'border-[var(--on-surface)] bg-[var(--on-surface)] text-[var(--surface-basis)]',
                      )}
                      onClick={() => toggleInput(mod)}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              )}
              {availableOutputs.length > 0 && (
                <div className="flex items-center gap-[var(--spacing-1)]">
                  <span className={FILTER_LABEL_CLASS}>Output</span>
                  {availableOutputs.map((mod) => (
                    <button
                      key={`out-${mod}`}
                      type="button"
                      className={cn(
                        'cursor-pointer rounded-full border border-[var(--outline-variant)] bg-transparent px-2 py-[2px] font-[var(--font-family-base)] text-[11px] font-medium capitalize text-[var(--on-surface-variant)] transition-all duration-[120ms]',
                        'hover:border-[var(--outline)] hover:text-[var(--on-surface)]',
                        'disabled:cursor-not-allowed disabled:opacity-30',
                        selectedOutputs.has(mod) &&
                          'border-[var(--on-surface)] bg-[var(--on-surface)] text-[var(--surface-basis)]',
                      )}
                      onClick={() => toggleOutput(mod)}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex items-center gap-[var(--spacing-2)] border-b border-[var(--outline-variant)] px-[var(--spacing-3)] py-[var(--spacing-2)] text-[var(--on-surface-variant)]">
            <Icon name="search" size={14} />
            <input
              ref={inputRef}
              className="flex-1 border-none bg-transparent font-[var(--font-family-base)] text-[length:var(--text-sm)] text-[var(--on-surface)] outline-none placeholder:text-[var(--on-surface-variant)] placeholder:opacity-50"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar modelo ou provedor..."
            />
          </div>
          <div className="flex-1 overflow-y-auto">
            {grouped.length === 0 ? (
              <div className="p-[var(--spacing-4)] text-center">
                <Typography variant="body" color="surface-variant">
                  Nenhum modelo encontrado
                </Typography>
              </div>
            ) : (
              grouped.map(([providerName, provModels]) => (
                <div key={providerName} className="pb-[var(--spacing-1)]">
                  <div
                    className="mx-[var(--spacing-2)] mt-[var(--spacing-1)] rounded-r-[var(--radius-sm)] border-l-[3px] bg-surface-container-high px-[var(--spacing-3)] py-[var(--spacing-2)] text-[10px] font-bold tracking-[0.06em] text-[var(--on-surface-variant)]"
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
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between gap-[var(--spacing-3)] border-none bg-transparent px-[var(--spacing-3)] py-[var(--spacing-2)] text-left font-[var(--font-family-base)] text-[length:var(--text-sm)] text-[var(--on-surface)]',
                        'hover:bg-surface-container-high',
                        m.id === value && 'bg-surface-container-high',
                      )}
                      onClick={() => handleSelect(m.id)}
                    >
                      <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
                        {m.name}
                      </span>
                      <span className="flex shrink-0 items-center gap-[var(--spacing-1)]">
                        {m.inputModalities.length > 0 && (
                          <span className="flex gap-[2px]">
                            {m.inputModalities.map((mod) => (
                              <span
                                key={mod}
                                className="whitespace-nowrap rounded-full border border-[var(--outline-variant)] px-1 text-[9px] capitalize text-[var(--on-surface-variant)] opacity-70"
                              >
                                {mod}
                              </span>
                            ))}
                          </span>
                        )}
                        <span
                          className="shrink-0 whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.03em] opacity-80"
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
