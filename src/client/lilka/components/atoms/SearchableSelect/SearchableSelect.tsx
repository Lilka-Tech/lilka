import type React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import './SearchableSelect.css';

export interface SearchableSelectOption {
  value: string;
  label: string;
  group?: string;
  meta?: string;
}

export interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  className?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Selecione...',
  searchPlaceholder = 'Buscar...',
  disabled,
  fullWidth,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    if (!search) return options;
    const q = search.toLowerCase();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.group && o.group.toLowerCase().includes(q)),
    );
  }, [options, search]);

  const grouped = useMemo(() => {
    const hasGroups = filtered.some((o) => o.group);
    if (!hasGroups) return null;

    const map = new Map<string, SearchableSelectOption[]>();
    for (const opt of filtered) {
      const key = opt.group || '';
      const arr = map.get(key);
      if (arr) {
        arr.push(opt);
      } else {
        map.set(key, [opt]);
      }
    }
    return Array.from(map.entries());
  }, [filtered]);

  const flatFiltered = useMemo(() => {
    if (!grouped) return filtered;
    return grouped.flatMap(([, opts]) => opts);
  }, [grouped, filtered]);

  const handleOpen = () => {
    if (disabled) return;
    setIsOpen(true);
    setSearch('');
    setHighlightedIndex(-1);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSelect = (val: string) => {
    onChange(val);
    setIsOpen(false);
    setSearch('');
  };

  const handleBlur = (e: React.FocusEvent) => {
    if (containerRef.current?.contains(e.relatedTarget as Node)) return;
    setIsOpen(false);
    setSearch('');
  };

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!isOpen) return;

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setHighlightedIndex((prev) =>
            prev < flatFiltered.length - 1 ? prev + 1 : 0,
          );
          break;
        case 'ArrowUp':
          e.preventDefault();
          setHighlightedIndex((prev) =>
            prev > 0 ? prev - 1 : flatFiltered.length - 1,
          );
          break;
        case 'Enter':
          e.preventDefault();
          if (highlightedIndex >= 0 && highlightedIndex < flatFiltered.length) {
            handleSelect(flatFiltered[highlightedIndex].value);
          }
          break;
        case 'Escape':
          e.preventDefault();
          setIsOpen(false);
          setSearch('');
          break;
      }
    },
    [isOpen, flatFiltered, highlightedIndex],
  );

  const rootClasses = [
    'searchable-select',
    fullWidth ? 'searchable-select--full-width' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const renderOption = (opt: SearchableSelectOption, flatIndex: number) => {
    const isSelected = opt.value === value;
    const isHighlighted = flatIndex === highlightedIndex;

    return (
      <button
        key={opt.value}
        type="button"
        role="option"
        aria-selected={isSelected}
        className={`searchable-select__option ${isSelected ? 'selected' : ''} ${isHighlighted ? 'highlighted' : ''}`}
        onClick={() => handleSelect(opt.value)}
        onMouseEnter={() => setHighlightedIndex(flatIndex)}
      >
        <span className="searchable-select__option-label">{opt.label}</span>
        {opt.meta && (
          <span className="searchable-select__option-meta">{opt.meta}</span>
        )}
        {isSelected && (
          <Icon
            name="check"
            size={14}
            className="searchable-select__option-check"
          />
        )}
      </button>
    );
  };

  return (
    <div
      className={rootClasses}
      ref={containerRef}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        className={`searchable-select__trigger ${isOpen ? 'open' : ''} ${disabled ? 'disabled' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={handleOpen}
      >
        {selectedOption ? (
          <span className="searchable-select__trigger-label">
            {selectedOption.label}
          </span>
        ) : (
          <span className="searchable-select__placeholder">{placeholder}</span>
        )}
        <Icon
          name="chevron-right"
          size={14}
          className={`searchable-select__arrow ${isOpen ? 'rotated' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="searchable-select__dropdown">
          <div className="searchable-select__search">
            <Icon name="search" size={14} />
            <input
              ref={inputRef}
              className="searchable-select__search-input"
              aria-label={searchPlaceholder}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setHighlightedIndex(-1);
              }}
              placeholder={searchPlaceholder}
            />
          </div>
          <div className="searchable-select__list" role="listbox">
            {flatFiltered.length === 0 ? (
              <div className="searchable-select__empty">
                Nenhum resultado
              </div>
            ) : grouped ? (
              grouped.map(([groupName, groupOpts]) => {
                const groupStart = flatFiltered.indexOf(groupOpts[0]);
                return (
                  <div key={groupName} className="searchable-select__group">
                    {groupName && (
                      <div className="searchable-select__group-header">
                        {groupName.toUpperCase()}
                      </div>
                    )}
                    {groupOpts.map((opt, i) => renderOption(opt, groupStart + i))}
                  </div>
                );
              })
            ) : (
              filtered.map((opt, i) => renderOption(opt, i))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
