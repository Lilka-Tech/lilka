import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { t as uiText } from '@/client/lilka/i18n';
import { useSidebarRail } from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';
import type { WorkSection } from './work-section';

interface WorkSegment {
  id: Extract<WorkSection, 'conversations' | 'agencies'>;
  label: string;
  icon: IconName;
}

interface WorkSidebarTopBarProps {
  activeSection: WorkSection;
  onSelectSection: (section: WorkSection) => void;
}

/**
 * Icons-only segmented control that heads the project work sidebar: Conversations
 * and Agencies. Archived lives as a small pinned icon in the titlebar (see
 * ElectronTitlebar). The collapse toggle is pinned to the titlebar's left extreme.
 * A titlebar-height band on top keeps the control clear of the drag region while
 * the sidebar divider still runs all the way to y=0.
 */
export function WorkSidebarTopBar({ activeSection, onSelectSection }: WorkSidebarTopBarProps) {
  const rail = useSidebarRail();
  const segments: WorkSegment[] = [
    { id: 'conversations', label: uiText('components.conversations.86d0e6'), icon: 'Chat' },
    { id: 'agencies', label: uiText('components.agencies.24a882'), icon: 'Agency' },
  ];

  return (
    <div className="lk-work-sidebar-topbar" data-rail={rail ? 'true' : undefined}>
      <div className="lk-work-sidebar-topbar__band" aria-hidden="true" />
      <nav className="lk-work-sidebar-topbar__segmented" aria-label={uiText('projects.work.areas.e91863')} data-rail={rail ? 'true' : undefined}>
        {segments.map((segment) => {
          // Archived reuses the Conversations/Agencies surfaces; keep the matching
          // segment highlighted while archived is active is not needed (archived is
          // toggled from the titlebar), so only exact matches are current.
          const active = segment.id === activeSection;
          return (
            <Tooltip key={segment.id} label={segment.label}>
              <button
                type="button"
                className="lk-work-sidebar-topbar__seg"
                aria-current={active ? 'page' : undefined}
                aria-label={segment.label}
                onClick={() => onSelectSection(segment.id)}
              >
                <Icon name={segment.icon} size="sm" style={{ color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
              </button>
            </Tooltip>
          );
        })}
      </nav>
    </div>
  );
}
