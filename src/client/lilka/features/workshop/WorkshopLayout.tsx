import type { CSSProperties } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { AgencyEditorShell } from './editors/agencies/AgencyEditorShell';
import { AgentEditorShell } from './editors/agents/AgentEditorShell';
import { CommandEditorShell } from './editors/commands/CommandEditorShell';
import { WorkshopEmptyEditor } from './WorkshopEmptyEditor';
import { WorkshopExplorer } from './WorkshopExplorer';
import { WorkshopResourceTypeNav } from './WorkshopResourceTypeNav';
import type { WorkshopResourceType } from './workshop.types';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

const WORKSHOP_RESPONSIVE_CSS = `
@media (max-width: 1200px) {
  [data-workshop-type-nav] { width: 52px !important; min-width: 52px !important; }
  [data-workshop-type-nav] [data-label] { display: none; }
  [data-workshop-type-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-workshop-explorer] { display: none; }
}
`;

export function WorkshopLayout() {
  const { projectId } = useActiveProject();
  const { toast, showSuccess, showInfo, hideToast } = useToast();

  return (
    <div style={rootStyle}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static responsive CSS, no user input */}
      <style dangerouslySetInnerHTML={{ __html: WORKSHOP_RESPONSIVE_CSS }} />
      <Routes>
        {/* Default: redirect to agents */}
        <Route index element={<Navigate to="agents" replace />} />

        {/* Resource type selected, but no resource selected */}
        <Route path=":resourceType" element={<WorkshopShell projectId={projectId} toast={{ showSuccess, showInfo }} />} />

        {/* Resource type + resource + section selected */}
        <Route path=":resourceType/:resourceId/:section" element={<WorkshopShell projectId={projectId} toast={{ showSuccess, showInfo }} />} />

        {/* Resource type + resource selected (no section - redirect to overview) */}
        <Route path=":resourceType/:resourceId" element={<WorkshopShell projectId={projectId} toast={{ showSuccess, showInfo }} />} />
      </Routes>

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

interface WorkshopShellProps {
  projectId: string;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}

function WorkshopShell({ projectId, toast }: WorkshopShellProps) {
  const params = useParams<{ resourceType?: string; resourceId?: string; section?: string }>();
  const navigate = useNavigate();

  const resourceType = (params.resourceType ?? 'agents') as WorkshopResourceType;
  const resourceId = params.resourceId ?? null;
  const section = params.section ?? null;

  const validTypes: WorkshopResourceType[] = ['agents', 'agencies', 'commands'];
  const activeType = validTypes.includes(resourceType) ? resourceType : 'agents';

  const handleTypeChange = (type: WorkshopResourceType) => {
    navigate(`/projects/${projectId}/workshop/${type}`, { replace: true });
  };

  const handleResourceSelect = (id: string) => {
    const targetSection = section ?? (activeType === 'agencies' ? 'flow' : 'overview');
    navigate(`/projects/${projectId}/workshop/${activeType}/${id}/${targetSection}`);
  };

  const handleSectionChange = (newSection: string) => {
    if (resourceId) {
      navigate(`/projects/${projectId}/workshop/${activeType}/${resourceId}/${newSection}`);
    }
  };

  return (
    <>
      <WorkshopResourceTypeNav activeType={activeType} onTypeChange={handleTypeChange} projectId={projectId} />
      <WorkshopExplorer resourceType={activeType} projectId={projectId} activeResourceId={resourceId} onSelectResource={handleResourceSelect} toast={toast} />
      <WorkshopEditorArea
        resourceType={activeType}
        resourceId={resourceId}
        section={section}
        projectId={projectId}
        onSectionChange={handleSectionChange}
        toast={toast}
      />
    </>
  );
}

interface EditorAreaProps {
  resourceType: WorkshopResourceType;
  resourceId: string | null;
  section: string | null;
  projectId: string;
  onSectionChange: (section: string) => void;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}

function WorkshopEditorArea({ resourceType, resourceId, section, projectId, onSectionChange, toast }: EditorAreaProps) {
  if (!resourceId) {
    return <WorkshopEmptyEditor resourceType={resourceType} />;
  }

  switch (resourceType) {
    case 'agents':
      return <AgentEditorShell agentId={resourceId} section={section ?? 'overview'} onSectionChange={onSectionChange} projectId={projectId} toast={toast} />;
    case 'agencies':
      return <AgencyEditorShell agencyId={resourceId} section={section ?? 'flow'} onSectionChange={onSectionChange} projectId={projectId} toast={toast} />;
    case 'commands':
      return (
        <CommandEditorShell commandId={resourceId} section={section ?? 'overview'} onSectionChange={onSectionChange} projectId={projectId} toast={toast} />
      );
    default:
      return <WorkshopEmptyEditor resourceType={resourceType} />;
  }
}
