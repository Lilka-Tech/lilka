import type { ActivityPanel } from '../../../hooks/useActivityBar';
import { FileExplorer } from './FileExplorer/FileExplorer';
import { SearchPanel } from './SearchPanel/SearchPanel';

interface LeftSidebarProps { activePanel: ActivityPanel; }

export function LeftSidebar({ activePanel }: LeftSidebarProps) {
  return (
    <div style={{ height: '100%', background: 'var(--surface-container)', borderRight: '1px solid var(--outline-variant)' }}>
      {activePanel === 'files' && <FileExplorer />}
      {activePanel === 'search' && <SearchPanel />}
      {activePanel === 'agents' && <PlaceholderPanel label="Agents" />}
      {activePanel === 'agencies' && <PlaceholderPanel label="Agencies" />}
      {activePanel === 'skills' && <PlaceholderPanel label="Skills" />}
    </div>
  );
}

function PlaceholderPanel({ label }: { label: string }) {
  return <div style={{ padding: 16, color: 'var(--on-surface-variant)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px' }}>{label} — Coming soon</div>;
}
