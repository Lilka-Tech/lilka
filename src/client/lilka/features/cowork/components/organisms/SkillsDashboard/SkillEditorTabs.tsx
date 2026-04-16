import type React from 'react';
import { useState } from 'react';
import type { OpenTab } from './types';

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
  const [hovered, setHovered] = useState(false);

  return (
    <button
      type="button"
      aria-label="Fechar aba"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        marginLeft: 'var(--spacing-1)',
        opacity: hovered ? 1 : 0.5,
        cursor: 'pointer',
        lineHeight: 1,
        fontSize: '14px',
        userSelect: 'none',
        background: 'transparent',
        border: 0,
        padding: 0,
        color: 'inherit',
      }}
    >
      ×
    </button>
  );
};

export const SkillEditorTabs: React.FC<SkillEditorTabsProps> = ({ tabs, activeTabId, onTabSelect, onTabClose }) => {
  if (tabs.length === 0) return null;

  return (
    <div
      role="tablist"
      style={{
        display: 'flex',
        gap: 0,
        background: 'var(--surface-container)',
        overflowX: 'auto',
        flexShrink: 0,
        borderBottom: '1px solid var(--outline-variant)',
      }}
    >
      {tabs.map((tab) => {
        const isActive = tab.fileId === activeTabId;
        return (
          <div
            key={tab.fileId}
            role="tab"
            tabIndex={0}
            aria-selected={isActive}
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
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: 'var(--spacing-2) var(--spacing-3)',
              cursor: 'pointer',
              fontSize: 'var(--text-sm)',
              borderRight: '1px solid var(--outline-variant)',
              background: isActive ? 'var(--surface-container-low)' : 'transparent',
              borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
              whiteSpace: 'nowrap',
              userSelect: 'none',
            }}
          >
            {tab.isDirty && (
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  background: 'var(--accent)',
                  borderRadius: '50%',
                  marginRight: 'var(--spacing-1)',
                  flexShrink: 0,
                }}
              />
            )}
            <span>{getFileName(tab.path)}</span>
            <CloseButton onClose={() => onTabClose(tab.fileId)} />
          </div>
        );
      })}
    </div>
  );
};
