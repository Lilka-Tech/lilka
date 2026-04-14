import type { OpenFile } from '@client/lilka/features/code/contexts/EditorContext';
import './TabBar.css';

interface TabBarProps {
  tabs: OpenFile[];
  activeFilePath: string | null;
  onTabClick: (path: string) => void;
  onTabClose: (path: string) => void;
}

export function TabBar({ tabs, activeFilePath, onTabClick, onTabClose }: TabBarProps) {
  return (
    <div className="tab-bar">
      {tabs.map((tab) => (
        <div
          key={tab.path}
          role="tab"
          tabIndex={0}
          aria-selected={tab.path === activeFilePath}
          className={`tab-bar__tab ${tab.path === activeFilePath ? 'tab-bar__tab--active' : ''}`}
          onClick={() => onTabClick(tab.path)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onTabClick(tab.path);
          }}
        >
          <span className="tab-bar__tab-name">
            {tab.isDirty && <span className="tab-bar__dot">●</span>}
            {tab.path.split('/').pop()}
          </span>
          <button
            type="button"
            className="tab-bar__close"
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
