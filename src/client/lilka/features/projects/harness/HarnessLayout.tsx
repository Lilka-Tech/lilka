import { type CSSProperties, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { KnowledgeLabsView } from '@/client/lilka/features/console/views/KnowledgeLabsView';
import { AgencyEditorShell } from '@/client/lilka/features/workshop/editors/agencies/AgencyEditorShell';
import { AgentEditorShell } from '@/client/lilka/features/workshop/editors/agents/AgentEditorShell';
import { CommandEditorShell } from '@/client/lilka/features/workshop/editors/commands/CommandEditorShell';
import { ToolEditorShell } from '@/client/lilka/features/workshop/editors/tools/ToolEditorShell';
import { ToolPackEditorShell } from '@/client/lilka/features/workshop/editors/tools/ToolPackEditorShell';
import { WorkshopEmptyEditor } from '@/client/lilka/features/workshop/WorkshopEmptyEditor';
import { WorkshopExplorer } from '@/client/lilka/features/workshop/WorkshopExplorer';
import { getSectionsForType, type WorkshopResourceType } from '@/client/lilka/features/workshop/workshop.types';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { ProjectRecordingsSection } from '../views/sections/ProjectRecordingsSection';
import { HarnessCategoryNav } from './HarnessCategoryNav';
import { HarnessContentShell } from './HarnessContentShell';
import { HarnessRedirect } from './HarnessRedirect';
import { HarnessSectionExplorer } from './HarnessSectionExplorer';
import { getSectionsForCategory, HARNESS_SECTIONS, type HarnessCategory, type HarnessSectionDef } from './harness.types';
import { HarnessAgenciesContent } from './sections/HarnessAgenciesContent';
import { HarnessAgentsContent } from './sections/HarnessAgentsContent';
import { HarnessBehaviorsContent } from './sections/HarnessBehaviorsContent';
import { HarnessChroniclesContent } from './sections/HarnessChroniclesContent';
import { HarnessCommandsContent } from './sections/HarnessCommandsContent';
import { HarnessConversationsContent } from './sections/HarnessConversationsContent';
import { HarnessGeneralContent } from './sections/HarnessGeneralContent';
import { HarnessGuidesContent } from './sections/HarnessGuidesContent';
import { HarnessImprovementsContent } from './sections/HarnessImprovementsContent';
import { HarnessMemoriesContent } from './sections/HarnessMemoriesContent';
import { HarnessSkillsContent } from './sections/HarnessSkillsContent';
import { HarnessSubscriptionContent } from './sections/HarnessSubscriptionContent';
import { HarnessTasksContent } from './sections/HarnessTasksContent';
import { HarnessTriggersContent } from './sections/HarnessTriggersContent';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

const harnessShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
  position: 'relative',
  isolation: 'isolate',
};

const HARNESS_RESPONSIVE_CSS = `
@media (max-width: 1200px) {
  [data-harness-category-nav] { width: 80px !important; min-width: 80px !important; }
  [data-harness-category-nav] [data-label] { white-space: normal; overflow-wrap: anywhere; }
  [data-harness-category-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-harness-explorer] { display: none; }
  [data-workshop-pane] { flex-direction: column !important; }
  [data-workshop-pane] [data-workshop-explorer] { width: 100% !important; min-width: 0 !important; max-width: none !important; max-height: 42%; border-right: 0; border-bottom: 1px solid var(--lk-border); }
  [data-workshop-pane][data-has-selection="true"] [data-workshop-explorer] { max-height: 200px; }
  [data-resource-editor-body] { flex-direction: column !important; }
  [data-resource-editor-nav] { width: 100% !important; min-width: 0 !important; box-sizing: border-box; flex-direction: row !important; overflow-x: auto; border-right: 0 !important; border-bottom: 1px solid var(--lk-border); padding: 4px !important; }
  [data-resource-editor-nav] > div { display: flex; flex-shrink: 0; }
  [data-resource-editor-nav] [data-section-group-label] { display: none; }
  [data-resource-editor-nav] button { width: auto !important; white-space: nowrap; }

}
`;

export function HarnessLayout() {
  const { toast, showSuccess, showInfo, showError, hideToast } = useToast();

  return (
    <div style={rootStyle}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static responsive CSS, no user input */}
      <style dangerouslySetInnerHTML={{ __html: HARNESS_RESPONSIVE_CSS }} />
      <Routes>
        <Route index element={<HarnessRedirect to="resources/agents" />} />
        <Route path="overview" element={<HarnessRedirect to="resources/agents" />} />
        <Route path="resources/sharing" element={<HarnessRedirect to="settings/general" />} />
        <Route path="settings/sharing" element={<HarnessRedirect to="settings/general" />} />
        <Route path="resources/:sectionId" element={<HarnessShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="harness-improvements" element={<HarnessRedirect to="resources/improvements" />} />
        <Route path="settings/team" element={<HarnessRedirect to="settings/general" />} />
        <Route path="settings/:sectionId" element={<HarnessShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="workshop" element={<HarnessRedirect to="workshop/agents" />} />
        <Route path="workshop/:resourceType" element={<HarnessWorkshopShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="workshop/:resourceType/:resourceId" element={<HarnessWorkshopShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="workshop/:resourceType/:resourceId/:section" element={<HarnessWorkshopShell toast={{ showSuccess, showInfo, showError }} />} />
        <Route path="*" element={<HarnessRedirect to="resources/agents" />} />
      </Routes>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

interface HarnessShellProps {
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

function HarnessShell({ toast }: HarnessShellProps) {
  const params = useParams<{ sectionId?: string; '*'?: string }>();
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const { harnessNavigationHidden } = useWorkspaceChrome();

  // Derive category and section from URL
  const { activeCategory, activeSection, canonicalPath } = useHarnessRoute(params);
  const activeSections = getSectionsForCategory(activeCategory);
  const showSectionPicker = harnessNavigationHidden && activeSections.length > 1;

  if (canonicalPath) return <Navigate to={`/projects/${projectId}/harness/${canonicalPath}`} replace />;

  const handleCategoryChange = (category: HarnessCategory) => {
    if (category === 'workshop') {
      navigate(`/projects/${projectId}/harness/workshop/agents`, {
        replace: true,
      });
      return;
    }
    const firstSection = getSectionsForCategory(category)[0];
    if (firstSection) {
      navigate(`/projects/${projectId}/harness/${firstSection.path}`, {
        replace: true,
      });
    }
  };

  const handleSectionSelect = (section: HarnessSectionDef) => {
    navigate(`/projects/${projectId}/harness/${section.path}`);
  };

  return (
    <div style={harnessShellStyle} data-harness-shell>
      <HarnessCategoryNav activeCategory={activeCategory} onCategoryChange={handleCategoryChange} />
      {activeSections.length > 1 && !harnessNavigationHidden ? (
        <HarnessSectionExplorer activeCategory={activeCategory} activeSectionId={activeSection?.id ?? null} onSelectSection={handleSectionSelect} />
      ) : null}
      <HarnessContentArea
        section={activeSection}
        category={activeCategory}
        sections={activeSections}
        onSectionSelect={handleSectionSelect}
        showSectionPicker={showSectionPicker}
        toast={toast}
      />
    </div>
  );
}

interface HarnessWorkshopShellProps {
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

function HarnessWorkshopShell({ toast }: HarnessWorkshopShellProps) {
  const params = useParams<{
    resourceType?: string;
    resourceId?: string;
    section?: string;
  }>();
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const { workshopExplorerHidden } = useWorkspaceChrome();

  const resourceType = (params.resourceType ?? 'agents') as WorkshopResourceType;
  const resourceId = params.resourceId ?? null;
  const section = params.section ?? null;

  const validTypes: WorkshopResourceType[] = ['agents', 'agencies', 'commands', 'tools'];
  const activeType = validTypes.includes(resourceType) ? resourceType : 'agents';
  if (!validTypes.includes(resourceType)) return <Navigate to={`/projects/${projectId}/harness/workshop/agents`} replace />;
  if (section && !getSectionsForType(activeType).some((candidate) => candidate.id === section)) {
    const fallback = activeType === 'agencies' ? 'flow' : 'overview';
    return <Navigate to={`/projects/${projectId}/harness/workshop/${activeType}/${encodeURIComponent(resourceId ?? '')}/${fallback}`} replace />;
  }

  const handleCategoryChange = (category: HarnessCategory) => {
    if (category === 'workshop') {
      navigate(`/projects/${projectId}/harness/workshop/agents`, {
        replace: true,
      });
      return;
    }
    const firstSection = getSectionsForCategory(category)[0];
    if (firstSection) {
      navigate(`/projects/${projectId}/harness/${firstSection.path}`, {
        replace: true,
      });
    }
  };

  const handleResourceSelect = (id: string) => {
    if (!id) {
      navigate(`/projects/${projectId}/harness/workshop/${activeType}`, {
        replace: true,
      });
      return;
    }
    const targetSection = section ?? (activeType === 'agencies' ? 'flow' : 'overview');
    navigate(`/projects/${projectId}/harness/workshop/${activeType}/${encodeURIComponent(id)}/${targetSection}`);
  };

  const handleSectionChange = (newSection: string) => {
    if (resourceId) {
      navigate(`/projects/${projectId}/harness/workshop/${activeType}/${encodeURIComponent(resourceId)}/${newSection}`);
    }
  };

  const handleResourceTypeChange = (nextType: WorkshopResourceType) => {
    navigate(`/projects/${projectId}/harness/workshop/${nextType}`);
  };

  return (
    <div style={harnessShellStyle} data-harness-shell>
      <HarnessCategoryNav activeCategory="workshop" onCategoryChange={handleCategoryChange} />
      <div
        data-workshop-pane
        data-has-selection={Boolean(resourceId)}
        style={{
          display: 'flex',
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        {!workshopExplorerHidden ? (
          <WorkshopExplorer
            resourceType={activeType}
            projectId={projectId}
            activeResourceId={resourceId}
            onSelectResource={handleResourceSelect}
            onResourceTypeChange={handleResourceTypeChange}
            toast={toast}
          />
        ) : null}
        <WorkshopEditorArea
          resourceType={activeType}
          resourceId={resourceId}
          section={section}
          projectId={projectId}
          onSectionChange={handleSectionChange}
          toast={toast}
        />
      </div>
    </div>
  );
}

interface EditorAreaProps {
  resourceType: WorkshopResourceType;
  resourceId: string | null;
  section: string | null;
  projectId: string;
  onSectionChange: (section: string) => void;
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

function WorkshopEditorArea({ resourceType, resourceId, section, projectId, onSectionChange, toast }: EditorAreaProps) {
  const navigate = useNavigate();

  const handleResourceCreated = (id: string) => {
    if (!id) return;
    const targetSection = section ?? (resourceType === 'agencies' ? 'flow' : 'overview');
    navigate(`/projects/${projectId}/harness/workshop/${resourceType}/${encodeURIComponent(id)}/${targetSection}`);
  };

  if (!resourceId) {
    return <WorkshopEmptyEditor resourceType={resourceType} projectId={projectId} onResourceCreated={handleResourceCreated} toast={toast} />;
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
    case 'tools':
      return resourceId.startsWith('pack:') ? (
        <ToolPackEditorShell packRef={resourceId.slice(5)} projectId={projectId} toast={toast} />
      ) : (
        <ToolEditorShell toolRef={resourceId} section={section ?? 'overview'} projectId={projectId} toast={toast} onSectionChange={onSectionChange} />
      );
    default:
      return <WorkshopEmptyEditor resourceType={resourceType} projectId={projectId} onResourceCreated={handleResourceCreated} toast={toast} />;
  }
}

export function useHarnessRoute(params: Parameters<typeof resolveFromUrl>[0]) {
  const { pathname } = useLocation();
  return resolveFromUrl(params, pathname);
}

export function resolveFromUrl(
  params: { sectionId?: string },
  pathname: string,
): {
  activeCategory: HarnessCategory;
  activeSection: HarnessSectionDef | null;
  canonicalPath: string | null;
} {
  // pathname pattern: /projects/:id/harness/resources/:sectionId | /projects/:id/harness/settings/:sectionId
  const pathAfterHarness = pathname.split('/harness/')[1] ?? 'resources/agents';

  // Workshop category is handled by a separate shell
  if (pathAfterHarness.startsWith('workshop')) {
    return {
      activeCategory: 'workshop',
      activeSection: null,
      canonicalPath: null,
    };
  }

  const section = HARNESS_SECTIONS.find((s) => s.path === pathAfterHarness);
  if (section) {
    return {
      activeCategory: section.category,
      activeSection: section,
      canonicalPath: null,
    };
  }

  // Fallback: try to find by sectionId param
  if (params.sectionId) {
    const byId = HARNESS_SECTIONS.find((s) => s.id === params.sectionId);
    if (byId)
      return {
        activeCategory: byId.category,
        activeSection: byId,
        canonicalPath: byId.path === pathAfterHarness ? null : byId.path,
      };
  }

  const resourcesSection = getSectionsForCategory('resources')[0] ?? null;
  const settingsSection = getSectionsForCategory('settings')[0] ?? null;
  if (pathAfterHarness.startsWith('settings/')) {
    return {
      activeCategory: 'settings',
      activeSection: settingsSection,
      canonicalPath: settingsSection?.path ?? 'settings/general',
    };
  }
  return {
    activeCategory: 'resources',
    activeSection: resourcesSection,
    canonicalPath: resourcesSection?.path ?? 'resources/agents',
  };
}

interface ContentAreaProps {
  section: HarnessSectionDef | null;
  category: HarnessCategory;
  sections: HarnessSectionDef[];
  onSectionSelect: (section: HarnessSectionDef) => void;
  showSectionPicker?: boolean;
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

const SECTION_DESCRIPTIONS: Record<string, string> = {
  agents: uiText('projects.available.in.this.project.s.broker.and.cowork.they.df4a9d'),
  agencies: uiText('projects.workflows.executed.in.this.project.create.and.monitor.tasks.fac30e'),
  tasks: uiText('projects.completed.and.archived.tasks.from.this.project.s.harness.a1b2d4'),
  conversations: uiText('projects.broker.and.cowork.conversation.history.using.this.project.s.860673'),
  commands: uiText('projects.commands.available.to.agents.and.automations.in.this.project.434c79'),
  memories: uiText('projects.persistent.project.memories.and.context.11f0f5'),
  guides: 'Project instructions, specifications, runbooks, and reference material available to agents.',
  chronicles: uiText('projects.harness.chronicles.listing.a1b2de'),
  knowledge: uiText('projects.knowledge.labs.owned.by.this.project.312315'),
  recordings: uiText('projects.videos.captured.and.saved.in.this.project.start.recordings.1a262f'),
  triggers: uiText('projects.automations.and.triggers.configured.for.the.project.ed8e61'),
  improvements: uiText('projects.improvement.manager.proposals.automatic.approval.and.scheduling.through.self.346bdf'),
  general: uiText('projects.project.name.local.folder.and.general.settings.a8cdec'),
  behaviors: uiText('projects.behavior.settings.owned.by.this.project.711b76'),
  subscription: uiText('subscription.section.description.a1f250'),
};

function HarnessContentArea({ section, category, sections, onSectionSelect, showSectionPicker = false, toast }: ContentAreaProps) {
  const { projectId } = useActiveProject();
  const [triggerHeaderActionsTarget, setTriggerHeaderActionsTarget] = useState<HTMLDivElement | null>(null);
  const [generalHeaderActionsTarget, setGeneralHeaderActionsTarget] = useState<HTMLDivElement | null>(null);
  const [behaviorsHeaderActionsTarget, setBehaviorsHeaderActionsTarget] = useState<HTMLDivElement | null>(null);

  if (!section) {
    return null;
  }

  const description = SECTION_DESCRIPTIONS[section.id];

  if (section.id === 'general') {
    return (
      <HarnessContentShell
        section={section}
        category={category}
        description={description}
        sectionOptions={sections}
        onSectionSelect={onSectionSelect}
        showSectionPicker={showSectionPicker}
        headerActions={<div ref={setGeneralHeaderActionsTarget} style={{ display: 'contents' }} />}
      >
        <HarnessGeneralContent headerActionsTarget={generalHeaderActionsTarget} />
      </HarnessContentShell>
    );
  }

  if (section.id === 'behaviors') {
    return (
      <HarnessContentShell
        section={section}
        category={category}
        description={description}
        sectionOptions={sections}
        onSectionSelect={onSectionSelect}
        showSectionPicker={showSectionPicker}
        headerActions={<div ref={setBehaviorsHeaderActionsTarget} style={{ display: 'contents' }} />}
      >
        <HarnessBehaviorsContent headerActionsTarget={behaviorsHeaderActionsTarget} />
      </HarnessContentShell>
    );
  }

  if (section.id === 'triggers') {
    return (
      <HarnessContentShell
        section={section}
        category={category}
        description={description}
        sectionOptions={sections}
        onSectionSelect={onSectionSelect}
        showSectionPicker={showSectionPicker}
        headerActions={<div ref={setTriggerHeaderActionsTarget} style={{ display: 'contents' }} />}
        flush
      >
        <HarnessTriggersContent headerActionsTarget={triggerHeaderActionsTarget} />
      </HarnessContentShell>
    );
  }

  return (
    <HarnessContentShell
      section={section}
      category={category}
      description={description}
      sectionOptions={sections}
      onSectionSelect={onSectionSelect}
      showSectionPicker={showSectionPicker}
    >
      {renderSectionContent(section.id, toast, projectId)}
    </HarnessContentShell>
  );
}

function renderSectionContent(sectionId: string, toast: ContentAreaProps['toast'], projectId: string) {
  switch (sectionId) {
    case 'agents':
      return <HarnessAgentsContent toast={toast} />;
    case 'agencies':
      return <HarnessAgenciesContent toast={toast} />;
    case 'tasks':
      return <HarnessTasksContent />;
    case 'conversations':
      return <HarnessConversationsContent />;
    case 'commands':
      return <HarnessCommandsContent />;
    case 'memories':
      return <HarnessMemoriesContent />;
    case 'guides':
      return <HarnessGuidesContent toast={toast} />;
    case 'skills':
      return <HarnessSkillsContent />;
    case 'chronicles':
      return <HarnessChroniclesContent />;
    case 'knowledge':
      return <KnowledgeLabsView projectId={projectId} />;
    case 'recordings':
      return <ProjectRecordingsSection embedded />;
    case 'triggers':
      return null; // Handled directly in HarnessContentArea with flush mode
    case 'improvements':
      return <HarnessImprovementsContent />;
    case 'subscription':
      return <HarnessSubscriptionContent />;
    case 'general':
      return null;
    case 'behaviors':
      return null;
    default:
      return <div style={{ padding: 20, color: 'var(--lk-fg-3)' }}>{uiText('projects.section.not.found.92b147')}</div>;
  }
}
