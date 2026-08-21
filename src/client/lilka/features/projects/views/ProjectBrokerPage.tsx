import { useCallback, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { type BrokerArchiveType, BrokerArchiveTypeSwitch } from '../components/BrokerArchiveTypeSwitch';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { ProjectAgenciesPage } from './ProjectAgenciesPage';

export type BrokerSection = 'conversations' | 'agencies' | 'archived';

const BROKER_SECTIONS: ContextNavItem[] = [
  { id: 'conversations', label: 'Conversas', icon: 'Chat' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
];

const BROKER_FOOTER_SECTIONS: ContextNavItem[] = [{ id: 'archived', label: 'Arquivados', icon: 'Archive' }];

function brokerSectionFromLocation(pathname: string, requestedView: string | null): BrokerSection {
  if (pathname.split('/').filter(Boolean)[2] === 'agencies') return 'agencies';
  if (requestedView === 'agencies' || requestedView === 'archived') return requestedView;
  return 'conversations';
}

export function ProjectBrokerPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { scope } = useActiveProject();
  const activeSection = brokerSectionFromLocation(location.pathname, searchParams.get('view'));
  const archiveType: BrokerArchiveType = searchParams.get('archive') === 'tasks' ? 'tasks' : 'conversations';

  const sectionItems = useMemo(
    () =>
      BROKER_SECTIONS.map((item) => ({
        ...item,
        count: item.id === 'agencies' ? scope?.linkedAgencies.length : undefined,
      })),
    [scope?.linkedAgencies.length],
  );

  const handleSectionChange = useCallback(
    (id: string) => {
      const nextSection = id as BrokerSection;
      const next = new URLSearchParams(searchParams);
      if (nextSection === 'conversations') next.delete('view');
      else next.set('view', nextSection);
      if (nextSection !== 'archived') next.delete('archive');

      if (nextSection !== 'agencies') {
        next.delete('agency');
        next.delete('task');
      }
      if (nextSection === 'agencies') next.delete('conversation');
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

  const handleArchiveTypeChange = useCallback(
    (nextType: BrokerArchiveType) => {
      const next = new URLSearchParams(searchParams);
      next.set('view', 'archived');
      if (nextType === 'conversations') next.delete('archive');
      else next.set('archive', nextType);
      next.delete('conversation');
      next.delete('task');
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

  if (!scope) return null;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
      <ContextNav
        items={sectionItems}
        footerItems={BROKER_FOOTER_SECTIONS}
        activeId={activeSection}
        onSelect={handleSectionChange}
        ariaLabel="Áreas do Broker"
      />
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
        {activeSection === 'agencies' || (activeSection === 'archived' && archiveType === 'tasks') ? (
          <ProjectAgenciesPage
            hideContextNav
            archived={activeSection === 'archived'}
            sidebarHeader={activeSection === 'archived' ? <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} /> : undefined}
          />
        ) : (
          <ChatPage
            projectScope={scope}
            hideContextNav
            category={activeSection === 'archived' ? 'archived' : 'all'}
            sidebarHeader={activeSection === 'archived' ? <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} /> : undefined}
          />
        )}
      </div>
    </div>
  );
}
