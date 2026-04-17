import type { OpenFile } from '@client/lilka/features/code/contexts/EditorContext';
import { cn } from '@/client/lilka/lib/utils';

interface TabBarProps {
  tabs: OpenFile[];
  activeFilePath: string | null;
  onTabClick: (path: string) => void;
  onTabClose: (path: string) => void;
}

export function TabBar({ tabs, activeFilePath, onTabClick, onTabClose }: TabBarProps) {
  return (
    <div className="flex h-8 overflow-x-auto border-b border-[color:var(--outline-variant)] bg-[color:var(--surface-container-lowest)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <div
          key={tab.path}
          role="tab"
          tabIndex={0}
          className={cn(
            'flex cursor-pointer items-center gap-2 whitespace-nowrap border-none border-r border-r-[color:var(--outline-variant)] bg-transparent px-4 font-[var(--font-family-base)] text-xs text-[color:var(--on-surface-variant)] [transition:background_var(--transition-fast)] outline-none',
            'hover:bg-[color:var(--surface-container-low)]',
            tab.path === activeFilePath && 'border-t border-t-[color:var(--on-surface)] bg-[color:var(--surface-container)] text-[color:var(--on-surface)]',
          )}
          onClick={() => onTabClick(tab.path)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onTabClick(tab.path);
            }
          }}
        >
          <span className="flex items-center">
            {tab.isDirty && <span className="mr-1 text-[color:var(--warning)]">●</span>}
            {tab.path.split('/').pop()}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded-[2px] border-none bg-transparent px-[2px] text-sm text-[color:var(--on-surface-variant)] opacity-50 hover:bg-[color:var(--surface-container-high)] hover:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onTabClose(tab.path);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
