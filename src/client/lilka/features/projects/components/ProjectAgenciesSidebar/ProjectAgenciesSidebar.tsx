import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { Stagger } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';

export interface ProjectAgenciesSidebarAgency {
  id: string;
  name: string;
}

export interface ProjectAgenciesSidebarProps {
  agencies: ProjectAgenciesSidebarAgency[];
  activeAgencyId: string | null;
  onSelectAgency: (agencyId: string) => void;
}

export function ProjectAgenciesSidebar({ agencies, activeAgencyId, onSelectAgency }: ProjectAgenciesSidebarProps) {
  if (agencies.length === 0) {
    return (
      <div style={{ padding: '10px 12px 16px', minHeight: 0 }}>
        <EmptyState icon="Agency" density="inline" title={uiText('projects.no.agencies.linked.to.this.project.1a80c9')} role="status" />
      </div>
    );
  }

  return (
    <nav
      style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 12px 16px', minHeight: 0 }}
      aria-label={uiText('projects.project.agencies.757643')}
    >
      <Stagger>
        {agencies.map((agency) => (
          <EntityListItem
            key={agency.id}
            showAvatar={false}
            name={agency.name}
            typeLabel="Workflow"
            active={agency.id === activeAgencyId}
            onClick={() => onSelectAgency(agency.id)}
          />
        ))}
      </Stagger>
    </nav>
  );
}
