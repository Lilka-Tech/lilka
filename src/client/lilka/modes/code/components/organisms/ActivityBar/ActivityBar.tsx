import { ActivityBarIcon } from '../../atoms/ActivityBarIcon/ActivityBarIcon';
import type { ActivityPanel } from '../../../hooks/useActivityBar';
import './ActivityBar.css';

interface ActivityBarProps {
  activePanel: ActivityPanel;
  onPanelChange: (panel: ActivityPanel) => void;
  onSettingsClick: () => void;
}

const PANELS: Array<{ id: ActivityPanel; icon: string; label: string }> = [
  { id: 'files', icon: '📁', label: 'Explorer' },
  { id: 'search', icon: '🔍', label: 'Search' },
  { id: 'agents', icon: '🤖', label: 'Agents' },
  { id: 'agencies', icon: '🏢', label: 'Agencies' },
  { id: 'skills', icon: '⚡', label: 'Skills' },
];

export function ActivityBar({ activePanel, onPanelChange, onSettingsClick }: ActivityBarProps) {
  return (
    <div className="activity-bar">
      <div className="activity-bar__top">
        {PANELS.map((panel) => (
          <ActivityBarIcon
            key={panel.id}
            icon={<span>{panel.icon}</span>}
            label={panel.label}
            isActive={activePanel === panel.id}
            onClick={() => onPanelChange(panel.id)}
          />
        ))}
      </div>
      <div className="activity-bar__bottom">
        <ActivityBarIcon icon={<span>⚙</span>} label="Settings" isActive={false} onClick={onSettingsClick} />
      </div>
    </div>
  );
}
