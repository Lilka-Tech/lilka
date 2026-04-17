import { Icon, type IconName } from '@/client/lilka/components/ui/icon';
import type { ActivityPanel } from '@client/lilka/features/code/hooks/useActivityBar';
import { ActivityBarIcon } from '../../ActivityBarIcon/ActivityBarIcon';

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
    <div className="flex h-7 w-full flex-shrink-0 items-center border-b border-[color:var(--outline-variant)] bg-[color:var(--surface-container-lowest)] px-2">
      <div className="flex flex-row items-center gap-1">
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
