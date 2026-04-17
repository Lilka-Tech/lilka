import type React from 'react';
import { cn } from '@/client/lilka/lib/utils';
import type { OpenTab } from '../types';

interface SkillEditorTabsProps {
  tabs: OpenTab[];
  activeTabId: string | null;
  onTabSelect: (fileId: string) => void;
  onTabClose: (fileId: string) => void;
}

function getFileName(path: string): string {
  return path.split('/').pop() || path;
}

const CloseButton: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  // Using CSS-only hover opacity (was state-driven `hovered`) — visually equivalent.
  return (
    <button
      type="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation();
          e.preventDefault();
          onClose();
        }
      }}
      className="ml-[var(--spacing-1)] cursor-pointer select-none border-none bg-transparent p-0 text-[14px] leading-none text-inherit opacity-50 hover:opacity-100"
      aria-label="Close tab"
    >
      ×
    </button>
  );
};

export const SkillEditorTabs: React.FC<SkillEditorTabsProps> = ({ tabs, activeTabId, onTabSelect, onTabClose }) => {
  if (tabs.length === 0) return null;

  return (
    <div role="tablist" className="flex shrink-0 overflow-x-auto border-b border-[color:var(--outline-variant)] bg-[color:var(--surface-container)]">
      {tabs.map((tab) => {
        const isActive = tab.fileId === activeTabId;
        return (
          <div
            key={tab.fileId}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            onClick={() => onTabSelect(tab.fileId)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onTabSelect(tab.fileId);
              }
            }}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onTabClose(tab.fileId);
              }
            }}
            className={cn(
              'flex cursor-pointer select-none items-center whitespace-nowrap border-r border-[color:var(--outline-variant)] border-b-2 px-[var(--spacing-3)] py-[var(--spacing-2)] text-[length:var(--text-sm)] outline-none',
              isActive ? 'bg-[color:var(--surface-container-low)] border-b-[color:var(--accent)]' : 'bg-transparent border-b-transparent',
            )}
          >
            {tab.isDirty && <span className="mr-[var(--spacing-1)] h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--accent)]" />}
            <span>{getFileName(tab.path)}</span>
            <CloseButton onClose={() => onTabClose(tab.fileId)} />
          </div>
        );
      })}
    </div>
  );
};
