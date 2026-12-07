import { useRef } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';

export interface TabItemProps {
  label: string;
  active?: boolean;
  onClick?: () => void;
  controlsId?: string;
}

export function TabItem({ label, active, onClick, controlsId }: TabItemProps) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLButtonElement>(null);
  const labelText = label.trim() || uiText('components.tab.13a169');

  const move = (direction: 1 | -1 | 'first' | 'last') => {
    const tablist = ref.current?.closest('[role="tablist"]');
    if (!tablist) return;
    const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])')];
    const index = ref.current ? tabs.indexOf(ref.current) : -1;
    if (index < 0 || tabs.length === 0) return;
    const next = direction === 'first' ? 0 : direction === 'last' ? tabs.length - 1 : (index + direction + tabs.length) % tabs.length;
    const target = tabs[next];
    target.focus();
    target.click();
  };

  return (
    <button
      ref={ref}
      type="button"
      role="tab"
      aria-selected={Boolean(active)}
      aria-controls={controlsId}
      tabIndex={active ? 0 : -1}
      title={labelText}
      data-motion={reduced ? 'reduce' : 'full'}
      className={cn(
        'lilka-tab-item',
        '-mb-px min-h-7 min-w-7 cursor-pointer select-none whitespace-nowrap border-0 bg-transparent',
        'max-w-full px-3 py-1.5',
        'border-b border-transparent',
        !reduced && 'lk-tab-motion',
        active ? 'active text-[var(--lk-fg)] border-b-[var(--lk-fg)]' : 'text-[var(--lk-fg-3)] hover:text-[var(--lk-fg)]',
      )}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          move(-1);
        } else if (event.key === 'Home') {
          event.preventDefault();
          move('first');
        } else if (event.key === 'End') {
          event.preventDefault();
          move('last');
        }
      }}
    >
      <Text as="span" size={11} weight={500} truncate>
        {labelText}
      </Text>
    </button>
  );
}
