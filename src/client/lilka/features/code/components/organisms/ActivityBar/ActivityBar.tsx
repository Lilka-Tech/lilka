import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon/Icon';
import type { ActivityPanel } from '../../../hooks/useActivityBar';
import { ActivityBarIcon } from '../../atoms/ActivityBarIcon/ActivityBarIcon';
import './ActivityBar.css';

interface ActivityBarProps {
  activePanel: ActivityPanel;
  onPanelChange: (panel: ActivityPanel) => void;
}

const PANELS: Array<{ id: ActivityPanel; icon: IconName; label: string }> = [
  { id: 'files', icon: 'folder', label: 'Explorer' },
  { id: 'search', icon: 'search', label: 'Search' },
];

export function ActivityBar({ activePanel, onPanelChange }: ActivityBarProps) {
  return (
    <div className="activity-bar">
      <div className="activity-bar__top">
        {PANELS.map((panel) => (
          <ActivityBarIcon
            key={panel.id}
            icon={<Icon name={panel.icon} size={18} />}
            label={panel.label}
            isActive={activePanel === panel.id}
            onClick={() => onPanelChange(panel.id)}
          />
        ))}
      </div>
    </div>
  );
}
