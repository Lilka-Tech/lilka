import { type CSSProperties, useState } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgencyEditorShell } from '@/client/lilka/features/workshop/editors/agencies/AgencyEditorShell';
import { AgentEditorShell } from '@/client/lilka/features/workshop/editors/agents/AgentEditorShell';
import { CommandEditorShell } from '@/client/lilka/features/workshop/editors/commands/CommandEditorShell';
import { WorkshopEmptyEditor } from '@/client/lilka/features/workshop/WorkshopEmptyEditor';
import { WorkshopExplorer } from '@/client/lilka/features/workshop/WorkshopExplorer';
import type { WorkshopResourceType } from '@/client/lilka/features/workshop/workshop.types';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { ProjectRecordingsSection } from '../views/sections/ProjectRecordingsSection';
import { HarnessCategoryNav } from './HarnessCategoryNav';
import { HarnessContentShell } from './HarnessContentShell';
import { HarnessSectionExplorer } from './HarnessSectionExplorer';
import { getSectionsForCategory, HARNESS_SECTIONS, type HarnessCategory, type HarnessSectionDef } from './harness.types';
import { HarnessAgenciesContent } from './sections/HarnessAgenciesContent';
import { HarnessAgentsContent } from './sections/HarnessAgentsContent';
import { HarnessBrowserContent } from './sections/HarnessBrowserContent';
import { HarnessCommandsContent } from './sections/HarnessCommandsContent';
import { HarnessConversationsContent } from './sections/HarnessConversationsContent';
import { HarnessGeneralContent } from './sections/HarnessGeneralContent';
import { HarnessImprovementsContent } from './sections/HarnessImprovementsContent';
import { HarnessMemoriesContent } from './sections/HarnessMemoriesContent';
import { HarnessOverviewContent } from './sections/HarnessOverviewContent';
import { HarnessSharingContent } from './sections/HarnessSharingContent';
import { HarnessTeamContent } from './sections/HarnessTeamContent';
import { HarnessTriggersContent } from './sections/HarnessTriggersContent';
import { HarnessWorkspacesContent } from './sections/HarnessWorkspacesContent';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

const HARNESS_RESPONSIVE_CSS = `
@media (max-width: 1200px) {
  [data-harness-category-nav] { width: 52px !important; min-width: 52px !important; }
  [data-harness-category-nav] [data-label] { display: none; }
  [data-harness-category-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-harness-explorer] { display: none; }
  [data-workshop-explorer] { display: none; }
}
`;

export function HarnessLayout() {
  const { toast, showSuccess, showInfo, showError, hideToast } = useToast();

  return (
    <div style={rootStyle}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static responsive CSS, no user input */}
      <style dangerouslySetInnerHTML={{ __html: HARNESS_RESPONSIVE_CSS }} />
      <Routes>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<HarnessShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="resources/:sectionId" element={<HarnessShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="harness-improvements" element={<Navigate to="resources/improvements" replace />} />
        <Route path="settings/:sectionId" element={<HarnessShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="workshop" element={<Navigate to="workshop/agents" replace />} />
        <Route path="workshop/:resourceType" element={<HarnessWorkshopShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="workshop/:resourceType/:resourceId" element={<HarnessWorkshopShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="workshop/:resourceType/:resourceId/:section" element={<HarnessWorkshopShell toast={{ showSuccess, showInfo, showError }} />} />
      </Routes>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

interface HarnessShellProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

function HarnessShell({ toast }: HarnessShellProps) {
  const params = useParams<{ sectionId?: string; '*'?: string }>();
  const navigate = useNavigate();
  const { projectId } = useActiveProject();

  // Derive category and section from URL
  const { activeCategory, activeSection } = resolveFromUrl(params, window.location.pathname);
  const activeSections = getSectionsForCategory(activeCategory);

  const handleCategoryChange = (category: HarnessCategory) => {
    if (category === 'workshop') {
      navigate(`/projects/${projectId}/harness/workshop/agents`, { replace: true });
      return;
    }
    const firstSection = getSectionsForCategory(category)[0];
    if (firstSection) {
      navigate(`/projects/${projectId}/harness/${firstSection.path}`, { replace: true });
    }
  };

  const handleSectionSelect = (section: HarnessSectionDef) => {
    navigate(`/projects/${projectId}/harness/${section.path}`);
  };

  return (
    <>
      <HarnessCategoryNav activeCategory={activeCategory} onCategoryChange={handleCategoryChange} />
      {activeSections.length > 1 ? (
        <HarnessSectionExplorer activeCategory={activeCategory} activeSectionId={activeSection?.id ?? null} onSelectSection={handleSectionSelect} />
      ) : null}
      <HarnessContentArea section={activeSection} category={activeCategory} sections={activeSections} onSectionSelect={handleSectionSelect} toast={toast} />
    </>
  );
}

interface HarnessWorkshopShellProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

function HarnessWorkshopShell({ toast }: HarnessWorkshopShellProps) {
  const params = useParams<{ resourceType?: string; resourceId?: string; section?: string }>();
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const { workshopExplorerHidden, toggleWorkshopExplorerHidden } = useWorkspaceChrome();

  const resourceType = (params.resourceType ?? 'agents') as WorkshopResourceType;
  const resourceId = params.resourceId ?? null;
  const section = params.section ?? null;

  const validTypes: WorkshopResourceType[] = ['agents', 'agencies', 'commands'];
  const activeType = validTypes.includes(resourceType) ? resourceType : 'agents';

  const handleCategoryChange = (category: HarnessCategory) => {
    if (category === 'workshop') {
      navigate(`/projects/${projectId}/harness/workshop/agents`, { replace: true });
      return;
    }
    const firstSection = getSectionsForCategory(category)[0];
    if (firstSection) {
      navigate(`/projects/${projectId}/harness/${firstSection.path}`, { replace: true });
    }
  };

  const handleResourceSelect = (id: string) => {
    const targetSection = section ?? (activeType === 'agencies' ? 'flow' : 'overview');
    navigate(`/projects/${projectId}/harness/workshop/${activeType}/${id}/${targetSection}`);
  };

  const handleSectionChange = (newSection: string) => {
    if (resourceId) {
      navigate(`/projects/${projectId}/harness/workshop/${activeType}/${resourceId}/${newSection}`);
    }
  };

  const handleResourceTypeChange = (nextType: WorkshopResourceType) => {
    navigate(`/projects/${projectId}/harness/workshop/${nextType}`);
  };

  return (
    <>
      <HarnessCategoryNav activeCategory="workshop" onCategoryChange={handleCategoryChange} />
      {!workshopExplorerHidden ? (
        <WorkshopExplorer
          resourceType={activeType}
          projectId={projectId}
          activeResourceId={resourceId}
          onSelectResource={handleResourceSelect}
          onResourceTypeChange={handleResourceTypeChange}
          toast={toast}
          onCollapse={toggleWorkshopExplorerHidden}
        />
      ) : (
        <WorkshopExplorerReveal onReveal={toggleWorkshopExplorerHidden} />
      )}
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

function WorkshopExplorerReveal({ onReveal }: { onReveal: () => void }) {
  return (
    <aside
      aria-label="Mostrar lista de recursos"
      style={{
        width: 42,
        minWidth: 42,
        display: 'flex',
        justifyContent: 'center',
        paddingTop: 10,
        borderRight: '1px solid var(--lk-border)',
        background: 'var(--lk-bg)',
      }}
    >
      <Button variant="ghost" size="sm" iconOnly onClick={onReveal} aria-label="Mostrar lista de agentes, agências e comandos">
        <Icon name="PanelLeftOpen" size="sm" />
      </Button>
    </aside>
  );
}

interface EditorAreaProps {
  resourceType: WorkshopResourceType;
  resourceId: string | null;
  section: string | null;
  projectId: string;
  onSectionChange: (section: string) => void;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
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

function resolveFromUrl(params: { sectionId?: string }, pathname: string): { activeCategory: HarnessCategory; activeSection: HarnessSectionDef | null } {
  // pathname pattern: /projects/:id/harness/overview | /projects/:id/harness/resources/:sectionId | /projects/:id/harness/settings/:sectionId
  const pathAfterHarness = pathname.split('/harness/')[1] ?? 'overview';

  // Workshop category is handled by a separate shell
  if (pathAfterHarness.startsWith('workshop')) {
    return { activeCategory: 'workshop', activeSection: null };
  }

  const section = HARNESS_SECTIONS.find((s) => s.path === pathAfterHarness);
  if (section) {
    return { activeCategory: section.category, activeSection: section };
  }

  // Fallback: try to find by sectionId param
  if (params.sectionId) {
    const byId = HARNESS_SECTIONS.find((s) => s.id === params.sectionId);
    if (byId) return { activeCategory: byId.category, activeSection: byId };
  }

  // Default to overview
  const overviewSection = HARNESS_SECTIONS.find((s) => s.id === 'overview') ?? null;
  return { activeCategory: 'overview', activeSection: overviewSection };
}

interface ContentAreaProps {
  section: HarnessSectionDef | null;
  category: HarnessCategory;
  sections: HarnessSectionDef[];
  onSectionSelect: (section: HarnessSectionDef) => void;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

const SECTION_DESCRIPTIONS: Record<string, string> = {
  overview: 'Objetivo e métricas do harness compartilhado.',
  sharing: 'Ao publicar o projeto, o pacote remoto preserva a continuidade do trabalho sem transportar credenciais ou acesso local.',
  agents: 'Disponíveis no Broker e no Cowork deste projeto. Usam skills, MCPs e memórias do harness sem mudar a configuração global do agente.',
  agencies: 'Workflows executados neste projeto. Crie e monitore tasks na área Agências do Broker.',
  conversations: 'Histórico de conversas do Broker e do Cowork que usam o harness deste projeto.',
  commands: 'Comandos disponíveis neste projeto para agentes e automações.',
  memories: 'Memórias persistentes e contexto do projeto.',
  browser: 'Sessões de navegação mantidas pelos agentes deste projeto.',
  recordings: 'Vídeos capturados e salvos neste projeto. Inicie novas gravações e gerencie o histórico em um só lugar.',
  triggers: 'Automações e gatilhos configurados para o projeto.',
  improvements: 'Propostas do Improvement Manager, aprovação automática e agendamento via Self Improvement.',
  workspaces: 'Workspaces Git pendentes de integração manual após alterações de agentes no Cowork.',
  general: 'Nome, pasta local e configurações gerais do projeto.',
  team: 'Convites, sincronização e prévia do snapshot remoto.',
};

function HarnessContentArea({ section, category, sections, onSectionSelect, toast }: ContentAreaProps) {
  const [triggerHeaderActionsTarget, setTriggerHeaderActionsTarget] = useState<HTMLDivElement | null>(null);

  if (!section) {
    const overviewSection = HARNESS_SECTIONS.find((s) => s.id === 'overview');
    if (!overviewSection) return null;
    return (
      <HarnessContentShell section={overviewSection} category="overview" description={SECTION_DESCRIPTIONS.overview}>
        <HarnessOverviewContent toast={toast} />
      </HarnessContentShell>
    );
  }

  const description = SECTION_DESCRIPTIONS[section.id];

  if (section.id === 'triggers') {
    return (
      <HarnessContentShell
        section={section}
        category={category}
        description={description}
        sectionOptions={sections}
        onSectionSelect={onSectionSelect}
        headerActions={<div ref={setTriggerHeaderActionsTarget} style={{ display: 'contents' }} />}
        flush
      >
        <HarnessTriggersContent headerActionsTarget={triggerHeaderActionsTarget} />
      </HarnessContentShell>
    );
  }

  return (
    <HarnessContentShell section={section} category={category} description={description} sectionOptions={sections} onSectionSelect={onSectionSelect}>
      {renderSectionContent(section.id, toast)}
    </HarnessContentShell>
  );
}

function renderSectionContent(sectionId: string, toast: ContentAreaProps['toast']) {
  switch (sectionId) {
    case 'overview':
      return <HarnessOverviewContent toast={toast} />;
    case 'sharing':
      return <HarnessSharingContent />;
    case 'agents':
      return <HarnessAgentsContent toast={toast} />;
    case 'agencies':
      return <HarnessAgenciesContent toast={toast} />;
    case 'conversations':
      return <HarnessConversationsContent />;
    case 'commands':
      return <HarnessCommandsContent />;
    case 'memories':
      return <HarnessMemoriesContent />;
    case 'browser':
      return <HarnessBrowserContent />;
    case 'recordings':
      return <ProjectRecordingsSection embedded />;
    case 'triggers':
      return null; // Handled directly in HarnessContentArea with flush mode
    case 'improvements':
      return <HarnessImprovementsContent />;
    case 'workspaces':
      return <HarnessWorkspacesContent />;
    case 'general':
      return <HarnessGeneralContent />;
    case 'team':
      return <HarnessTeamContent />;
    default:
      return <div style={{ padding: 20, color: 'var(--lk-fg-3)' }}>Seção não encontrada.</div>;
  }
}
