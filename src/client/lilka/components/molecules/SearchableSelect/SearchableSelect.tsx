import { Check, ChevronsUpDown } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/client/lilka/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/client/lilka/components/ui/popover';
import { cn } from '@/client/lilka/lib/utils';

export interface SearchableSelectOption {
  value: string;
  label: string;
  group?: string;
  meta?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  className?: string;
  contentClassName?: string;
}

/**
 * SearchableSelect molecule built on shadcn/ui Command + Popover.
 * Supports grouped options (via `option.group`) and meta text per option.
 */
export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Selecione...',
  searchPlaceholder = 'Buscar...',
  emptyMessage = 'Nenhum resultado',
  disabled,
  fullWidth,
  className,
  contentClassName,
}) => {
  const [open, setOpen] = useState(false);

  const selectedOption = options.find((o) => o.value === value);

  const grouped = useMemo(() => {
    const hasGroups = options.some((o) => o.group);
    if (!hasGroups) return null;

    const map = new Map<string, SearchableSelectOption[]>();
    for (const opt of options) {
      const key = opt.group ?? '';
      const arr = map.get(key);
      if (arr) arr.push(opt);
      else map.set(key, [opt]);
    }
    return Array.from(map.entries());
  }, [options]);

  const renderItem = (opt: SearchableSelectOption) => {
    const isSelected = opt.value === value;
    // `value` on CommandItem drives cmdk filtering; include group + meta so
    // users can search by those too, matching legacy behavior.
    const searchKey = [opt.label, opt.group, opt.meta].filter(Boolean).join(' ');

    return (
      <CommandItem
        key={opt.value}
        value={searchKey}
        disabled={opt.disabled}
        onSelect={() => {
          onChange(opt.value);
          setOpen(false);
        }}
        className="flex items-center justify-between gap-2"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Check className={cn('h-4 w-4 shrink-0', isSelected ? 'opacity-100' : 'opacity-0')} />
          <span className="truncate">{opt.label}</span>
        </div>
        {opt.meta && (
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">{opt.meta}</span>
        )}
      </CommandItem>
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'flex h-10 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
            fullWidth ? 'w-full' : 'w-auto',
            className,
          )}
        >
          <span className={cn('truncate', !selectedOption && 'text-muted-foreground')}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className={cn('w-[--radix-popover-trigger-width] p-0', contentClassName)}
        align="start"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            {grouped ? (
              grouped.map(([groupName, groupOpts]) => (
                <CommandGroup key={groupName || '__ungrouped'} heading={groupName || undefined}>
                  {groupOpts.map(renderItem)}
                </CommandGroup>
              ))
            ) : (
              <CommandGroup>{options.map(renderItem)}</CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
