import { type CSSProperties, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { Text } from '@/client/lilka/components/ui/text';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { HarnessKnowledgeContent } from '@/client/lilka/features/projects/harness/sections/HarnessKnowledgeContent';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { ProjectRecordingsSection } from '../views/sections/ProjectRecordingsSection';
import { HarnessContentShell } from './HarnessContentShell';
import { HarnessRedirect } from './HarnessRedirect';
import { HarnessSectionExplorer } from './HarnessSectionExplorer';
import { getSectionsForCategory, HARNESS_SECTIONS, type HarnessCategory, type HarnessSectionDef } from './harness.types';
import { HarnessAgenciesContent } from './sections/HarnessAgenciesContent';
import { HarnessAgentsContent } from './sections/HarnessAgentsContent';
import { HarnessBrowserContent } from './sections/HarnessBrowserContent';
import { HarnessCommandsContent } from './sections/HarnessCommandsContent';
import { HarnessConversationsContent } from './sections/HarnessConversationsContent';
import { HarnessGeneralContent } from './sections/HarnessGeneralContent';
import { HarnessHooksContent } from './sections/HarnessHooksContent';
import { HarnessImprovementsContent } from './sections/HarnessImprovementsContent';
import { HarnessMemoriesContent } from './sections/HarnessMemoriesContent';
import { HarnessSecretsContent } from './sections/HarnessSecretsContent';
import { HarnessSkillsContent } from './sections/HarnessSkillsContent';
import { HarnessTasksContent } from './sections/HarnessTasksContent';
import { HarnessToolsContent } from './sections/HarnessToolsContent';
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
@media (max-width: 900px) {
  [data-harness-explorer] { display: none; }
  [data-resource-editor-body] { flex-direction: column !important; }
  [data-resource-editor-nav] { width: 100% !important; min-width: 0 !important; box-sizing: border-box; flex-direction: row !important; overflow-x: auto; border-right: 0 !important; border-bottom: 1px solid var(--lk-border); padding: 4px !important; }
  [data-resource-editor-nav] > div { display: flex; flex-shrink: 0; }
  [data-resource-editor-nav] [data-section-group-label] { display: none; }
  [data-resource-editor-nav] button { width: auto !important; white-space: nowrap; }
}
`;

export interface HarnessToast {
  showSuccess: (msg: string) => void;
  showInfo: (msg: string) => void;
  showError: (msg: string) => void;
}

export interface HarnessResourceRouteProps {
  resourceId: string | null;
  editorSection: string | null;
  onSelectResource: (id: string | null, requestedSection?: string) => void;
  onEditorSectionChange: (section: string) => void;
  toast: HarnessToast;
}

const VALID_WORKSHOP_REDIRECT_SECTIONS = new Set(['agents', 'lines', 'commands', 'tools', 'hooks']);

function WorkshopLegacyRedirect() {
  const { projectId } = useActiveProject();
  const params = useParams<{ resourceType?: string; resourceId?: string; editorSection?: string }>();
  const sectionId = params.resourceType && VALID_WORKSHOP_REDIRECT_SECTIONS.has(params.resourceType) ? params.resourceType : 'agents';
  let target = `/projects/${projectId}/harness/resources/${sectionId}`;
  if (params.resourceId) {
    target += `/${encodeURIComponent(params.resourceId)}`;
    if (params.editorSection) target += `/${encodeURIComponent(params.editorSection)}`;
  }
  return <Navigate to={target} replace />;
}

export function HarnessLayout() {
  const { success: showSuccess, info: showInfo, error: showError } = useAppToast();
  const toast: HarnessToast = { showSuccess, showInfo, showError };

  return (
    <main style={rootStyle} aria-label={uiText('harness.name')}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static responsive CSS, no user input */}
      <style dangerouslySetInnerHTML={{ __html: HARNESS_RESPONSIVE_CSS }} />
      <Routes>
        <Route index element={<HarnessRedirect to="resources/agents" />} />
        <Route path="overview" element={<HarnessRedirect to="resources/agents" />} />
        <Route path="resources/sharing" element={<HarnessRedirect to="resources/general" />} />
        <Route path="resources/:sectionId" element={<HarnessShell toast={toast} />} />
        <Route path="resources/:sectionId/:resourceId" element={<HarnessShell toast={toast} />} />
        <Route path="resources/:sectionId/:resourceId/:editorSection" element={<HarnessShell toast={toast} />} />
        <Route path="harness-improvements" element={<HarnessRedirect to="resources/improvements" />} />
        <Route path="settings/*" element={<HarnessRedirect to="resources/general" />} />
        <Route path="workshop" element={<HarnessRedirect to="resources/agents" />} />
        <Route path="workshop/:resourceType" element={<WorkshopLegacyRedirect />} />
        <Route path="workshop/:resourceType/:resourceId" element={<WorkshopLegacyRedirect />} />
        <Route path="workshop/:resourceType/:resourceId/:editorSection" element={<WorkshopLegacyRedirect />} />
        <Route path="*" element={<HarnessRedirect to="resources/agents" />} />
      </Routes>
    </main>
  );
}

interface HarnessShellProps {
  toast: HarnessToast;
}

function defaultEditorSectionFor(sectionId: string): string {
  if (sectionId === 'lines') return 'flow';
  if (sectionId === 'hooks') return 'hooks';
  return 'overview';
}

function HarnessShell({ toast }: HarnessShellProps) {
  const params = useParams<{ sectionId?: string; resourceId?: string; editorSection?: string }>();
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const { harnessNavigationHidden } = useWorkspaceChrome();

  const { activeCategory, activeSection, canonicalPath } = useHarnessRoute(params);
  const activeSections = getSectionsForCategory(activeCategory);
  const showSectionPicker = harnessNavigationHidden && activeSections.length > 1;

  if (canonicalPath) return <Navigate to={`/projects/${projectId}/harness/${canonicalPath}`} replace />;

  const sectionId = activeSection?.id ?? 'agents';
  const resourceId = params.resourceId ?? null;
  const editorSection = params.editorSection ?? null;

  const handleSectionSelect = (section: HarnessSectionDef) => {
    navigate(`/projects/${projectId}/harness/${section.path}`);
  };

  const handleSelectResource = (id: string | null, requestedSection?: string) => {
    if (!id) {
      navigate(`/projects/${projectId}/harness/resources/${sectionId}`, { replace: true });
      return;
    }
    const targetSection = requestedSection ?? editorSection ?? defaultEditorSectionFor(sectionId);
    navigate(`/projects/${projectId}/harness/resources/${sectionId}/${encodeURIComponent(id)}/${targetSection}`);
  };

  const handleEditorSectionChange = (nextSection: string) => {
    if (!resourceId) return;
    navigate(`/projects/${projectId}/harness/resources/${sectionId}/${encodeURIComponent(resourceId)}/${nextSection}`);
  };

  return (
    <div style={harnessShellStyle} data-harness-shell>
      {activeSections.length > 1 && !harnessNavigationHidden ? (
        <HarnessSectionExplorer activeCategory={activeCategory} activeSectionId={activeSection?.id ?? null} onSelectSection={handleSectionSelect} />
      ) : null}
      <HarnessContentArea
        section={activeSection}
        category={activeCategory}
        sections={activeSections}
        onSectionSelect={handleSectionSelect}
        showSectionPicker={showSectionPicker}
        resourceRoute={{
          resourceId,
          editorSection,
          onSelectResource: handleSelectResource,
          onEditorSectionChange: handleEditorSectionChange,
          toast,
        }}
      />
    </div>
  );
}

export function useHarnessRoute(params: Parameters<typeof resolveFromUrl>[0]) {
  const { pathname } = useLocation();
  return resolveFromUrl(params, pathname);
}

export function resolveFromUrl(
  params: { sectionId?: string; resourceId?: string; editorSection?: string },
  pathname: string,
): {
  activeCategory: HarnessCategory;
  activeSection: HarnessSectionDef | null;
  canonicalPath: string | null;
} {
  const pathAfterHarness = pathname.split('/harness/')[1] ?? 'resources/agents';
  const resourcesSection = getSectionsForCategory('resources')[0] ?? null;

  if (pathAfterHarness.startsWith('settings/')) {
    const normalizedId = params.sectionId === 'lines' ? 'agencies' : params.sectionId;
    const requested = normalizedId ? HARNESS_SECTIONS.find((s) => s.id === normalizedId) : null;
    const target = requested ?? HARNESS_SECTIONS.find((candidate) => candidate.id === 'general') ?? resourcesSection;
    return {
      activeCategory: 'resources',
      activeSection: target,
      canonicalPath: target?.path ?? 'resources/general',
    };
  }

  if (params.sectionId) {
    const byId = HARNESS_SECTIONS.find((s) => s.id === params.sectionId);
    if (byId) {
      return {
        activeCategory: byId.category,
        activeSection: byId,
        canonicalPath: null,
      };
    }
  }

  const section = HARNESS_SECTIONS.find((s) => s.path === pathAfterHarness);
  if (section) {
    return {
      activeCategory: section.category,
      activeSection: section,
      canonicalPath: null,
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
  resourceRoute: HarnessResourceRouteProps;
}

const SECTION_DESCRIPTIONS: Record<string, string> = {
  agents: uiText('projects.available.in.this.project.s.broker.and.cowork.they.df4a9d'),
  lines: uiText('projects.workflows.executed.in.this.project.create.and.monitor.tasks.fac30e'),
  tasks: uiText('projects.completed.and.archived.tasks.from.this.project.s.harness.a1b2d4'),
  conversations: uiText('projects.broker.and.cowork.conversation.history.using.this.project.s.860673'),
  commands: uiText('projects.commands.available.to.agents.and.automations.in.this.project.434c79'),
  memories: 'Memória principal (memory.md) e demais memórias em .agents/memories/.',
  skills: 'Skills do projeto e subprojetos (.agents/skills/), com SKILL.md, scripts e tool.yaml.',
  tools: 'Tools declarativas instaladas em ~/.agents/tools/ (Global) e .agents/tools/ (Projeto), agrupadas por pack.',
  knowledge: uiText('projects.knowledge.labs.owned.by.this.project.312315'),
  secrets: uiText('secrets.harness.section.description.4e2a18'),
  recordings: uiText('projects.videos.captured.and.saved.in.this.project.start.recordings.1a262f'),
  triggers: uiText('projects.automations.and.triggers.configured.for.the.project.ed8e61'),
  improvements: uiText('projects.improvement.manager.proposals.automatic.approval.and.scheduling.through.self.346bdf'),
  general: uiText('projects.project.name.local.folder.and.general.settings.a8cdec'),
  browser: uiText('browser.profile.sectionDescription'),
  hooks: 'Pacotes de hooks TypeScript (.agents/hooks/) atribuíveis a cada agente do projeto.',
};

function HarnessContentArea({ section, category, sections, onSectionSelect, showSectionPicker = false, resourceRoute }: ContentAreaProps) {
  const { projectId } = useActiveProject();
  const [generalHeaderActionsTarget, setGeneralHeaderActionsTarget] = useState<HTMLDivElement | null>(null);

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

  const isFocusedLineEditor = section.id === 'lines' && Boolean(resourceRoute.resourceId);
  const isToolsWorkspace = section.id === 'tools';
  const hideSectionSelect = section.id === 'lines' || isToolsWorkspace;

  return (
    <HarnessContentShell
      section={section}
      category={category}
      description={description}
      flush={isFocusedLineEditor || isToolsWorkspace}
      compactBreadcrumbOnly={isFocusedLineEditor}
      onBreadcrumbSectionClick={isFocusedLineEditor ? () => resourceRoute.onSelectResource(null) : undefined}
      sectionOptions={hideSectionSelect ? [] : sections}
      onSectionSelect={hideSectionSelect ? undefined : onSectionSelect}
      showSectionPicker={hideSectionSelect ? false : showSectionPicker}
    >
      {renderSectionContent(section.id, resourceRoute, projectId)}
    </HarnessContentShell>
  );
}

function renderSectionContent(sectionId: string, resourceRoute: HarnessResourceRouteProps, projectId: string) {
  switch (sectionId) {
    case 'agents':
      return <HarnessAgentsContent {...resourceRoute} />;
    case 'lines':
      return <HarnessAgenciesContent {...resourceRoute} />;
    case 'tasks':
      return <HarnessTasksContent />;
    case 'conversations':
      return <HarnessConversationsContent />;
    case 'commands':
      return <HarnessCommandsContent {...resourceRoute} />;
    case 'memories':
      return <HarnessMemoriesContent />;
    case 'skills':
      return <HarnessSkillsContent />;
    case 'hooks':
      return <HarnessHooksContent projectId={projectId} {...resourceRoute} />;
    case 'tools':
      return <HarnessToolsContent {...resourceRoute} />;
    case 'knowledge':
      return <HarnessKnowledgeContent />;
    case 'secrets':
      return <HarnessSecretsContent />;
    case 'recordings':
      return <ProjectRecordingsSection embedded />;
    case 'triggers':
      return <HarnessTriggersContent />;
    case 'improvements':
      return <HarnessImprovementsContent />;
    case 'browser':
      return <HarnessBrowserContent />;
    case 'general':
      return null;
    case 'behaviors':
      return null;
    default:
      return (
        <Text as="div" tone="muted" style={{ padding: 20 }}>
          {uiText('projects.section.not.found.92b147')}
        </Text>
      );
  }
}
