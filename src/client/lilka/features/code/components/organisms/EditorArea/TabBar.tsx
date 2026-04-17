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
    <div className="flex h-8 overflow-x-auto border-b border-border bg-bg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const isActive = tab.path === activeFilePath;
        return (
          <div
            key={tab.path}
            role="tab"
            tabIndex={0}
            className={cn(
              'group -mb-px flex cursor-pointer items-center gap-2 whitespace-nowrap border-b border-transparent bg-transparent px-4 font-sans text-xs transition-colors duration-fast ease-out outline-none',
              'text-fg-muted hover:text-fg',
              isActive && 'border-b-accent text-fg',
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
              {tab.isDirty && <span className="mr-1 text-accent">●</span>}
              {tab.path.split('/').pop()}
            </span>
            <button
              type="button"
              className="cursor-pointer rounded-sm border-none bg-transparent px-[2px] text-sm text-fg-subtle opacity-60 transition-colors duration-fast ease-out hover:text-accent hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onTabClose(tab.path);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
